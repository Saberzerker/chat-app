package com.chatapp.chat;

import com.chatapp.chat.RepoActivityChanged.Item;
import com.chatapp.chat.RepoActivityChanged.Payload;
import com.chatapp.github.GitHubFailure;
import com.chatapp.github.RepoFeed;
import com.chatapp.github.RepoFeed.Event;
import com.chatapp.github.RepoFeed.Poll;
import com.chatapp.github.RepoService;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * Repo activity: a job looks at each repo room's GitHub repo every few minutes, a member can ask for a check now, and
 * the Activity tab reads what was saved. Rules that keep it safe:
 * <ul>
 * <li>One check per room at a time: it takes a lease (checking_until) in the database first, so a second check, a
 * second server or a restart in the middle cannot double up. A lease left by a dead server runs out in 90 seconds.</li>
 * <li>Nothing is stored or posted twice: rows are inserted with ON CONFLICT DO NOTHING on (room, github_id), and the
 * rows, the chat posts and the new ETags are saved in ONE transaction, so a crash loses nothing and repeats nothing.</li>
 * <li>The first check of a room saves what is there and posts nothing.</li>
 * <li>GitHub is called outside any transaction, and never while a database lock is held.</li>
 * </ul>
 * shortcut: the job runs inside every server instance. The lease keeps two instances from checking the same room, but
 * each would keep its own "GitHub said wait" state and per-user budget. Move the job to one instance (or a leader lock) before running two.
 */
@Service
@EnableScheduling
class RepoActivityService {

    static final int MAX_PAGE = 50;
    static final int DEFAULT_PAGE = 30;
    /** At most this many chat posts per check; the rest are saved and shown in the tab only. */
    static final int POSTS_PER_CHECK = 5;
    /** Only things that happened within this many hours are posted to the chat (old pull requests get touched again and again). */
    static final int POST_MAX_AGE_HOURS = 24;
    /** Nothing older than this is stored (branches are kept: they are what remembers which branches exist). */
    static final int KEEP_DAYS = 90;
    static final int LEASE_SECONDS = 90;
    static final int EVENT_ITEMS = 10;
    static final Set<String> KINDS = Set.of("pr", "branch", "issue", "build", "release");

    private static final Logger log = LoggerFactory.getLogger(RepoActivityService.class);

    /** A page. nextBefore is the cursor for the next (older) page, null at the end. unavailable: the repo went private or away. */
    record Listing(List<Item> items, String nextBefore, boolean unavailable, Instant checkedAt) {}

    /** retryAfterSeconds is set when nothing was checked: too soon after the last check, or a check is already running. */
    record Refreshed(boolean refreshed, int newEvents, Integer retryAfterSeconds, boolean unavailable, Instant checkedAt) {}

    private record Room(UUID chat, String owner, String name, Map<String, String> etags, boolean baselined) {}

    private final JdbcClient db;
    private final Members members;
    private final MessageService messages;
    private final RepoFeed feed;
    private final RepoService github;
    private final RepoActivityProperties props;
    private final TransactionTemplate tx;
    private final JsonMapper json;

    RepoActivityService(JdbcClient db, Members members, MessageService messages, RepoFeed feed, RepoService github, RepoActivityProperties props,
            TransactionTemplate tx, JsonMapper json) {
        this.db = db;
        this.members = members;
        this.messages = messages;
        this.feed = feed;
        this.github = github;
        this.props = props;
        this.tx = tx;
        this.json = json;
    }

    // ---- reading ----

    /** Members only (404 for anyone else, and for rooms that are not repo rooms). Newest first; before is the cursor from the last page. */
    Listing list(UUID me, UUID chat, String kind, String before, Integer limit) {
        int n = limit == null ? DEFAULT_PAGE : limit;
        if (n < 1 || n > MAX_PAGE || kind != null && !KINDS.contains(kind)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        member(me, chat);
        touch(chat);
        Instant at = null;
        long id = 0;
        if (before != null) {
            String[] p = before.split("_");
            try {
                at = Instant.EPOCH.plus(Long.parseLong(p[0]), ChronoUnit.MICROS);
                id = Long.parseLong(p[1]);
            } catch (RuntimeException e) { // also a too short cursor
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            }
        }
        List<Item> rows = db.sql("""
                select id, kind, action, title, url, actor, happened_at from public.repo_activity
                where conversation_id = :c and action <> 'existing' and (cast(:kind as text) is null or kind = :kind)
                  and (cast(:at as timestamptz) is null or (happened_at, id) < (cast(:at as timestamptz), :id))
                order by happened_at desc, id desc limit :n""")
                .param("c", chat).param("kind", kind).param("at", at == null ? null : java.sql.Timestamp.from(at)).param("id", id).param("n", n + 1)
                .query((rs, i) -> new Item(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6), ConversationService.instant(rs, "happened_at")))
                .list();
        String next = null;
        if (rows.size() > n) {
            rows = rows.subList(0, n);
            Item last = rows.get(n - 1);
            next = micros(last.happenedAt()) + "_" + last.id();
        }
        var state = db.sql("select unavailable_at is not null, last_checked_at from public.repo_rooms where conversation_id = :c").param("c", chat)
                .query((rs, i) -> new Object[] {rs.getBoolean(1), ConversationService.instant(rs, "last_checked_at")}).single();
        return new Listing(rows, next, (Boolean) state[0], (Instant) state[1]);
    }

    private static long micros(Instant t) {
        return t.getEpochSecond() * 1_000_000 + t.getNano() / 1000;
    }

    // ---- checking on request ----

    /**
     * Checks the room's repo now. Members only. Asks GitHub at most once a minute per room (a call that is too soon, or
     * that finds a check already running, answers refreshed=false with nothing asked) and spends the member's GitHub
     * budget (429 when it is spent). GitHub busy or asked us to wait: 503 with Retry-After. Saved activity is not touched then.
     */
    Refreshed refresh(UUID me, UUID chat) {
        member(me, chat);
        touch(chat);
        var s = db.sql("""
                select unavailable_at is not null, last_checked_at, baselined_at is not null,
                       coalesce(extract(epoch from now() - last_checked_at), 1e9) as since
                from public.repo_rooms where conversation_id = :c""").param("c", chat)
                .query((rs, i) -> new Object[] {rs.getBoolean(1), ConversationService.instant(rs, "last_checked_at"), rs.getBoolean(3), rs.getDouble("since")}).single();
        Instant checked = (Instant) s[1];
        if ((Boolean) s[0]) {
            return new Refreshed(false, 0, null, true, checked);
        }
        double since = (Double) s[3];
        if ((Boolean) s[2] && since < props.refreshSeconds()) {
            return new Refreshed(false, 0, (int) Math.ceil(props.refreshSeconds() - since), false, checked);
        }
        Room room = claim(chat);
        if (room == null) {
            return new Refreshed(false, 0, 5, false, checked);
        }
        try {
            github.charge(me.toString(), RepoFeed.CALLS);
            int added = check(room);
            var after = db.sql("select unavailable_at is not null, last_checked_at from public.repo_rooms where conversation_id = :c").param("c", chat)
                    .query((rs, i) -> new Object[] {rs.getBoolean(1), ConversationService.instant(rs, "last_checked_at")}).single();
            return new Refreshed(true, added, null, (Boolean) after[0], (Instant) after[1]);
        } finally {
            release(chat);
        }
    }

    // ---- the job ----

    /**
     * Looks for rooms that are due, a few at a time (oldest check first), so checks spread out instead of all firing at once.
     * When GitHub says wait, the rest of this round is skipped: every room waits, and the next round tries again.
     */
    @Scheduled(initialDelayString = "${repo-activity.tick-seconds:15}", fixedDelayString = "${repo-activity.tick-seconds:15}", timeUnit = TimeUnit.SECONDS)
    void tick() {
        try {
            for (UUID chat : due()) {
                Room room = claim(chat);
                if (room == null) {
                    continue;
                }
                try {
                    check(room);
                } catch (GitHubFailure f) {
                    log.info("GitHub is busy ({}); repo checks wait", f.code());
                    return;
                } catch (RuntimeException e) {
                    log.warn("Checking a repo room failed: {}", e.toString());
                    db.sql("update public.repo_rooms set last_checked_at = now() where conversation_id = :c").param("c", chat).update(); // not again at once
                } finally {
                    release(chat);
                }
            }
        } catch (RuntimeException e) {
            log.warn("The repo activity job failed: {}", e.toString());
        }
    }

    /**
     * Rooms whose turn it is. Active (see RepoActivityProperties) every checkSeconds, idle every idleCheckSeconds, long-unused never;
     * a room never checked is always due; gone repos and rooms being checked right now are left out.
     */
    List<UUID> due() {
        return db.sql("""
                select rr.conversation_id from public.repo_rooms rr
                left join lateral (select m.created_at from public.messages m
                                   where m.conversation_id = rr.conversation_id and m.kind <> 'system' order by m.seq desc limit 1) lm on true
                cross join lateral (select greatest(rr.last_viewed_at, lm.created_at) as seen) s
                where rr.unavailable_at is null and (rr.checking_until is null or rr.checking_until < now())
                  and (rr.baselined_at is null
                       or case when s.seen > now() - (:ah * interval '1 hour') then coalesce(rr.last_checked_at, '-infinity') < now() - (:fast * interval '1 second')
                               when s.seen > now() - (:id * interval '1 day') then coalesce(rr.last_checked_at, '-infinity') < now() - (:slow * interval '1 second')
                               else false end)
                order by rr.last_checked_at nulls first limit :n""")
                .param("ah", props.activeHours()).param("fast", props.checkSeconds()).param("id", props.idleDays()).param("slow", props.idleCheckSeconds())
                .param("n", props.roomsPerTick()).query(UUID.class).list();
    }

    // ---- one check ----

    /** Takes the room's lease, or returns null when a check is already running (or the repo is gone). */
    private Room claim(UUID chat) {
        return db.sql("""
                update public.repo_rooms set checking_until = now() + (:s * interval '1 second')
                where conversation_id = :c and unavailable_at is null and (checking_until is null or checking_until < now())
                returning repo_owner, repo_name, cast(etags as text), baselined_at is not null""")
                .param("s", LEASE_SECONDS).param("c", chat)
                .query((rs, i) -> new Room(chat, rs.getString(1), rs.getString(2), json.readValue(rs.getString(3), new TypeReference<HashMap<String, String>>() {}), rs.getBoolean(4)))
                .optional().orElse(null);
    }

    private void release(UUID chat) {
        db.sql("update public.repo_rooms set checking_until = null where conversation_id = :c").param("c", chat).update();
    }

    /** Asks GitHub (no transaction open), then saves everything in one. Returns how many new rows were saved. */
    private int check(Room room) {
        Poll poll = feed.poll(room.owner(), room.name(), room.etags());
        List<Object> events = new ArrayList<>();
        int added = tx.execute(s -> store(room, poll, events));
        events.forEach(messages::publish);
        return added;
    }

    private int store(Room room, Poll poll, List<Object> events) {
        UUID chat = room.chat();
        if (poll.gone()) { // private, missing or blocked: stop for good. The room and its saved activity stay.
            db.sql("update public.repo_rooms set unavailable_at = now(), last_checked_at = now(), checking_until = null where conversation_id = :c").param("c", chat).update();
            return 0;
        }
        UUID sender = db.sql("select created_by from public.conversations where id = :c for update").param("c", chat).query(UUID.class).single(); // the lock a message send takes
        Instant now = Instant.now(), oldest = now.minus(KEEP_DAYS, ChronoUnit.DAYS), postable = now.minus(POST_MAX_AGE_HOURS, ChronoUnit.HOURS);
        List<Map<String, Object>> rows = new ArrayList<>();
        Map<String, Event> byId = new HashMap<>();
        poll.events().stream().sorted(Comparator.comparing((Event e) -> e.at() == null ? now : e.at()).thenComparing(Event::id)).forEach(e -> {
            Instant at = e.at() == null ? now : e.at();
            if (at.isBefore(oldest) || byId.putIfAbsent(e.id(), e) != null) {
                return;
            }
            Map<String, Object> r = new LinkedHashMap<>();
            r.put("github_id", e.id());
            r.put("kind", e.kind());
            // The first check only remembers which branches exist; they are not "new".
            r.put("action", !room.baselined() && e.kind().equals("branch") ? "existing" : e.action());
            r.put("title", e.title());
            r.put("url", e.url());
            r.put("actor", e.actor());
            r.put("happened_at", at.toString());
            rows.add(r);
        });
        List<Item> added = new ArrayList<>();
        Map<Long, String> githubIds = new HashMap<>();
        if (!rows.isEmpty()) {
            db.sql("""
                    insert into public.repo_activity (conversation_id, github_id, kind, action, title, url, actor, happened_at)
                    select :c, x.github_id, x.kind, x.action, x.title, x.url, x.actor, x.happened_at
                    from jsonb_to_recordset(cast(:j as jsonb)) as x(github_id text, kind text, action text, title text, url text, actor text, happened_at timestamptz)
                    order by x.happened_at, x.github_id
                    on conflict (conversation_id, github_id) do nothing
                    returning id, github_id, action""")
                    .param("c", chat).param("j", json.writeValueAsString(rows))
                    .query((rs, i) -> {
                        Event e = byId.get(rs.getString(2));
                        githubIds.put(rs.getLong(1), e.id());
                        return new Item(rs.getLong(1), e.kind(), rs.getString(3), e.title(), e.url(), e.actor(), e.at() == null ? now : e.at());
                    }).list().stream().filter(i -> !i.action().equals("existing")).forEach(added::add);
        }
        if (room.baselined()) { // the first check posts nothing: it only records what is there
            List<Item> post = added.stream().filter(i -> worthPosting(i) && !i.happenedAt().isBefore(postable)).toList();
            for (Item i : post.subList(Math.max(0, post.size() - POSTS_PER_CHECK), post.size())) {
                Map<String, Object> content = new LinkedHashMap<>();
                content.put("event", "repo_activity");
                content.put("kind", i.kind());
                content.put("action", i.action());
                content.put("title", i.title());
                content.put("url", i.url());
                content.put("actor", i.actor());
                // The same id always gives the same message id, so even a bug cannot post one thing twice.
                Message m = messages.append(chat, sender, UUID.nameUUIDFromBytes((chat + "|" + githubIds.get(i.id())).getBytes(java.nio.charset.StandardCharsets.UTF_8)), "system", json.writeValueAsString(content));
                events.add(new MessageCreated(m, members.recipients(chat, m.seq())));
            }
            if (!added.isEmpty()) {
                List<Item> shown = added.subList(Math.max(0, added.size() - EVENT_ITEMS), added.size());
                events.add(new RepoActivityChanged(fanout(chat), new Payload(chat, shown, added.size() > EVENT_ITEMS)));
            }
        }
        db.sql("delete from public.repo_activity where conversation_id = :c and kind <> 'branch' and happened_at < now() - (:d * interval '1 day')").param("c", chat).param("d", KEEP_DAYS).update();
        db.sql("""
                update public.repo_rooms set etags = cast(:e as jsonb), last_checked_at = now(), baselined_at = coalesce(baselined_at, now()), checking_until = null
                where conversation_id = :c""").param("e", json.writeValueAsString(poll.etags())).param("c", chat).update();
        return added.size();
    }

    /** Merged pull requests, failed builds and releases are the only things the chat hears about. */
    private static boolean worthPosting(Item i) {
        return switch (i.kind()) {
            case "pr" -> i.action().equals("merged");
            case "build" -> i.action().equals("failure") || i.action().equals("timed_out");
            case "release" -> true;
            default -> false;
        };
    }

    // ---- helpers ----

    /** 404 unless the caller is an active member of this repo room (a stranger learns nothing about the room). */
    private void member(UUID me, UUID chat) {
        boolean ok = db.sql("""
                select exists (select 1 from public.conversation_members m join public.repo_rooms rr on rr.conversation_id = m.conversation_id
                               where m.conversation_id = :c and m.user_id = :u and m.left_at_seq is null)""")
                .param("c", chat).param("u", me).query(Boolean.class).single();
        if (!ok) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
    }

    /** Someone is looking: keeps the room on the fast schedule. Written at most once a minute per room. */
    private void touch(UUID chat) {
        db.sql("update public.repo_rooms set last_viewed_at = now() where conversation_id = :c and last_viewed_at < now() - interval '1 minute'").param("c", chat).update();
    }

    /** Who is told live: every member, or nobody in a room over FANOUT_MAX (they fetch, as for messages). */
    private Set<UUID> fanout(UUID chat) {
        List<UUID> ids = db.sql("select user_id from public.conversation_members where conversation_id = :c and left_at_seq is null limit " + (GroupService.FANOUT_MAX + 1))
                .param("c", chat).query(UUID.class).list();
        return ids.size() > GroupService.FANOUT_MAX ? Set.of() : Set.copyOf(ids);
    }
}
