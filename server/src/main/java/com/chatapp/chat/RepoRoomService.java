package com.chatapp.chat;

import com.chatapp.chat.Api.Asked;
import com.chatapp.chat.Api.Conversation;
import com.chatapp.chat.Api.JoinRequest;
import com.chatapp.chat.Api.JoinRequests;
import com.chatapp.chat.Api.Preview;
import com.chatapp.chat.Api.Repo;
import com.chatapp.chat.JoinRequestChanged.Payload;
import com.chatapp.chat.Members.Locked;
import com.chatapp.github.RepoService;
import com.chatapp.profile.ProfileService;
import com.chatapp.sandbox.Wall;
import com.chatapp.profile.PublicProfile;
import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

/**
 * Repo rooms: a third chat type that works like a group (same Members rules, same adding path) plus "ask to join".
 * Everything runs in the group's transaction pattern: the conversation row is locked first, so a decision, a
 * withdrawal, a new request and a member change never overlap. Nothing here calls GitHub except creating a room.
 */
@Service
class RepoRoomService {

    /** Rooms one person may create: per hour, and in total. */
    static final int ROOMS_PER_HOUR = 5;
    static final int ROOMS_TOTAL = 20;
    /** Requests one person may have waiting at once, and may send per day (withdrawn and decided ones count). */
    static final int OPEN_REQUESTS = 10;
    static final int REQUESTS_PER_DAY = 20;
    /** Requests waiting in one room: stops a crowd of accounts burying the admins. */
    static final int PENDING_PER_ROOM = 200;
    /** After a decline the same person may ask again this many days later. */
    static final int COOLDOWN_DAYS = 7;

    private final JdbcClient db;
    private final Members members;
    private final GroupService groups;
    private final ConversationService conversations;
    private final ProfileService profiles;
    private final RepoService github;
    private final TransactionTemplate tx;
    private final Wall wall;

    RepoRoomService(JdbcClient db, Members members, GroupService groups, ConversationService conversations, ProfileService profiles,
            RepoService github, TransactionTemplate tx, Wall wall) {
        this.db = db;
        this.members = members;
        this.groups = groups;
        this.conversations = conversations;
        this.profiles = profiles;
        this.github = github;
        this.tx = tx;
        this.wall = wall;
    }

    // ---- creating ----

    /**
     * Anyone may make a room for any public repo (GitHub confirms it is public): a room gives no access to the repo, which is
     * public anyway. owner_verified says whether the creator's own GitHub login is the repo's owner. Many rooms per repo are allowed.
     */
    Conversation create(UUID me, String url, boolean historyOpen) {
        profiles.ensureExists(me);
        String[] repo = github.publicRepo(url, me.toString());
        String name = repo[0] + "/" + repo[1];
        UUID[] chat = new UUID[1];
        groups.run(events -> {
            lockPerson("rooms", me); // two creations at once cannot both slip under the limit
            long[] n = db.sql("select count(*) filter (where created_at > now() - interval '1 hour'), count(*) from public.conversations where created_by = :me and type = 'repo'")
                    .param("me", me).query((rs, i) -> new long[] {rs.getLong(1), rs.getLong(2)}).single();
            if (n[0] >= ROOMS_PER_HOUR || n[1] >= ROOMS_TOTAL) {
                throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Too many repo rooms");
            }
            boolean verified = db.sql("select coalesce(lower(github_username) = lower(:o), false) from public.profiles where id = :me")
                    .param("o", repo[0]).param("me", me).query(Boolean.class).single();
            chat[0] = db.sql("insert into public.conversations (type, name, history_open, created_by) values ('repo', :n, :h, :me) returning id")
                    .param("n", name).param("h", historyOpen).param("me", me).query(UUID.class).single();
            db.sql("insert into public.conversation_members (conversation_id, user_id, role, joined_at) values (:c, :u, 'admin', clock_timestamp())").param("c", chat[0]).param("u", me).update();
            db.sql("insert into public.repo_rooms (conversation_id, repo_owner, repo_name, owner_verified, last_checked_at) values (:c, :o, :r, :v, now())")
                    .param("c", chat[0]).param("o", repo[0]).param("r", repo[1]).param("v", verified).update();
            groups.post(events, chat[0], me, "created", Map.of("actor_id", me, "name", name, "user_ids", Set.of()));
            groups.changed(events, chat[0], "created", Set.of(me));
            return null;
        });
        return conversations.get(me, chat[0]);
    }

    // ---- what anyone may see ----

    /** 404 for anything that is not a repo room. A member gets the same shape, marked is_member. */
    Preview preview(UUID me, UUID chat) {
        Repo repo = db.sql("select repo_owner, repo_name, owner_verified from public.repo_rooms where conversation_id = :c").param("c", chat)
                .query((rs, i) -> new Repo(rs.getString(1), rs.getString(2), rs.getBoolean(3))).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (isActiveMember(chat, me)) {
            return new Preview(chat, "repo", repo, true, "none", null, null);
        }
        profiles.ensureExists(me); // the wall rule needs the caller's profile
        requireSameSide(me, chat);
        var last = db.sql("""
                select id, status, decided_at + (:d * interval '1 day') as retry_at from public.join_requests
                where conversation_id = :c and user_id = :me order by created_at desc limit 1""")
                .param("d", COOLDOWN_DAYS).param("c", chat).param("me", me)
                .query((rs, i) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2), ConversationService.instant(rs, "retry_at")}).optional();
        if (last.isPresent()) {
            Object[] l = last.get();
            if ("pending".equals(l[1])) {
                return new Preview(chat, "repo", repo, false, "pending", (UUID) l[0], null);
            }
            if ("declined".equals(l[1]) && ((Instant) l[2]).isAfter(Instant.now())) {
                return new Preview(chat, "repo", repo, false, "declined", null, (Instant) l[2]);
            }
        }
        return new Preview(chat, "repo", repo, false, "none", null, null);
    }

    // ---- asking ----

    /** 201 for a new request, 200 for the one already open. A member gets 409; a limit or a recent decline gets 429. */
    Asked ask(UUID me, UUID chat) {
        profiles.ensureExists(me);
        Asked[] out = new Asked[1];
        groups.run(events -> {
            lockRoom(chat);
            if (isActiveMember(chat, me)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Already a member");
            }
            requireSameSide(me, chat);
            var open = db.sql("select id from public.join_requests where conversation_id = :c and user_id = :me and status = 'pending'")
                    .param("c", chat).param("me", me).query(UUID.class).optional();
            if (open.isPresent()) {
                out[0] = new Asked(request(open.get()), false);
                return null;
            }
            lockPerson("asks", me); // the person's limits span rooms, which have separate locks
            boolean cooling = db.sql("""
                    select exists (select 1 from public.join_requests where conversation_id = :c and user_id = :me and status = 'declined'
                                   and decided_at + (:d * interval '1 day') > now())""")
                    .param("c", chat).param("me", me).param("d", COOLDOWN_DAYS).query(Boolean.class).single();
            long[] n = db.sql("""
                    select count(*) filter (where status = 'pending'), count(*) filter (where created_at > now() - interval '1 day')
                    from public.join_requests where user_id = :me""").param("me", me).query((rs, i) -> new long[] {rs.getLong(1), rs.getLong(2)}).single();
            long inRoom = db.sql("select count(*) from public.join_requests where conversation_id = :c and status = 'pending'").param("c", chat).query(Long.class).single();
            if (cooling || n[0] >= OPEN_REQUESTS || n[1] >= REQUESTS_PER_DAY || inRoom >= PENDING_PER_ROOM) {
                throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Too many requests");
            }
            UUID id = db.sql("insert into public.join_requests (conversation_id, user_id) values (:c, :me) returning id")
                    .param("c", chat).param("me", me).query(UUID.class).single();
            events.add(new JoinRequestChanged(admins(chat), new Payload(id, chat, me, "pending")));
            out[0] = new Asked(request(id), true);
            return null;
        });
        return out[0];
    }

    /**
     * Takes the request back. The row stays (status withdrawn) so it still counts toward the daily limit. Nothing to take
     * back, or already withdrawn, is fine (204, no event); a request an admin already decided is a 409.
     */
    void withdraw(UUID me, UUID chat, UUID requestId) {
        groups.run(events -> {
            lockRoom(chat);
            var mine = db.sql("select status from public.join_requests where id = :r and conversation_id = :c and user_id = :me")
                    .param("r", requestId).param("c", chat).param("me", me).query(String.class).optional();
            if (mine.isEmpty()) {
                return null;
            }
            if ("withdrawn".equals(mine.get())) {
                return null;
            }
            if (!"pending".equals(mine.get())) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Already decided");
            }
            db.sql("update public.join_requests set status = 'withdrawn', decided_at = now() where id = :r").param("r", requestId).update();
            events.add(new JoinRequestChanged(admins(chat), new Payload(requestId, chat, me, "withdrawn")));
            return null;
        });
    }

    // ---- admins ----

    /** The waiting requests, oldest first. 404 for a stranger, 403 for a member who is not an active admin. */
    JoinRequests list(UUID me, UUID chat) {
        return tx.execute(s -> {
            admin(chat, me);
            return new JoinRequests(db.sql(REQUEST + " where r.conversation_id = :c and r.status = 'pending' order by r.created_at, r.id limit " + PENDING_PER_ROOM)
                    .param("c", chat).query(RepoRoomService::mapRequest).list());
        });
    }

    /**
     * Approve or decline. The same decision again is a harmless 200 (two admins tapping together), the opposite one a 409.
     * Approving adds the person exactly as an admin's "add members" does, so the room's history setting applies; someone
     * who got in another way meanwhile just has the request closed. A full room (409) leaves the request waiting.
     */
    JoinRequest decide(UUID me, UUID chat, UUID requestId, String status) {
        groups.run(events -> {
            Locked l = admin(chat, me);
            var r = db.sql("select user_id, status from public.join_requests where id = :r and conversation_id = :c for update")
                    .param("r", requestId).param("c", chat).query((rs, i) -> new Object[] {rs.getObject(1, UUID.class), rs.getString(2)}).optional()
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
            if ("withdrawn".equals(r[1])) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND);
            }
            if (!"pending".equals(r[1])) {
                if (status.equals(r[1])) {
                    return null;
                }
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Already decided");
            }
            UUID who = (UUID) r[0];
            db.sql("update public.join_requests set status = :s, decided_at = now(), decided_by = :me where id = :r")
                    .param("s", status).param("me", me).param("r", requestId).update();
            if (status.equals("approved")) {
                groups.addLocked(events, chat, me, l, new LinkedHashSet<>(List.of(who)));
            }
            Set<UUID> told = admins(chat);
            told.add(who);
            events.add(new JoinRequestChanged(told, new Payload(requestId, chat, who, status)));
            return null;
        });
        return request(requestId);
    }

    /**
     * Deletes the room for everyone: the conversation row goes, and with it messages, members, requests and activity (cascades).
     * Files are left to AttachmentService.sweepStrayFiles, which removes files no row names after a day.
     * 404 not a member or not a repo room, 403 not an active admin, 400 the typed name is not the repo's "owner/name".
     */
    void delete(UUID me, UUID chat, String fullName) {
        groups.run(events -> {
            Locked l = members.lock(chat, me);
            if (!"repo".equals(l.type())) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND);
            }
            l.requireAdmin();
            String name = db.sql("select repo_owner || '/' || repo_name from public.repo_rooms where conversation_id = :c").param("c", chat).query(String.class).single();
            if (!name.equals(fullName)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Type the repo's full name to delete the room");
            }
            Map<UUID, ChatChanged.Update> told = new java.util.LinkedHashMap<>();
            db.sql("select user_id from public.conversation_members where conversation_id = :c and left_at_seq is null").param("c", chat).query(UUID.class).list()
                    .forEach(u -> told.put(u, new ChatChanged.Update(chat, "repo", "deleted", null, null, null)));
            db.sql("delete from public.conversations where id = :c").param("c", chat).update();
            events.add(new ChatChanged(told));
            return null;
        });
    }

    // ---- helpers ----

    /** A room belongs to its creator's side of the sandbox wall: anyone on the other side gets 404, as if there were no room. */
    private void requireSameSide(UUID me, UUID chat) {
        wall.require(me, db.sql("select created_by from public.conversations where id = :c").param("c", chat).query(UUID.class).single());
    }

    private static final String REQUEST = "select r.id, r.conversation_id, r.status, r.created_at, r.decided_at, p.id as pid, p.username, p.display_name, p.avatar_path, p.github_username, p.sandbox_id is not null as demo"
            + " from public.join_requests r join public.profiles p on p.id = r.user_id";

    private static JoinRequest mapRequest(java.sql.ResultSet rs, int i) throws java.sql.SQLException {
        return new JoinRequest(rs.getObject("id", UUID.class), rs.getObject("conversation_id", UUID.class),
                new PublicProfile(rs.getObject("pid", UUID.class), rs.getString("username"), rs.getString("display_name"), rs.getString("avatar_path"), rs.getString("github_username"), rs.getBoolean("demo")),
                rs.getString("status"), ConversationService.instant(rs, "created_at"), ConversationService.instant(rs, "decided_at"));
    }

    private JoinRequest request(UUID id) {
        return db.sql(REQUEST + " where r.id = :id").param("id", id).query(RepoRoomService::mapRequest).single();
    }

    /** Locks the room's conversation row (the lock every member change and message send takes). 404 unless it is a repo room. */
    private void lockRoom(UUID chat) {
        db.sql("select c.id from public.conversations c join public.repo_rooms rr on rr.conversation_id = c.id where c.id = :c for update")
                .param("c", chat).query(UUID.class).optional().orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    /** Needs a transaction. The caller must be an active admin of this repo room; anything else about the room is 404. */
    private Locked admin(UUID chat, UUID me) {
        Locked l = members.lock(chat, me);
        if (!"repo".equals(l.type())) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        return l.requireAdmin();
    }

    private Set<UUID> admins(UUID chat) {
        return new LinkedHashSet<>(db.sql("select user_id from public.conversation_members where conversation_id = :c and role = 'admin' and left_at_seq is null")
                .param("c", chat).query(UUID.class).list());
    }

    private boolean isActiveMember(UUID chat, UUID me) {
        return db.sql("select exists (select 1 from public.conversation_members where conversation_id = :c and user_id = :u and left_at_seq is null)")
                .param("c", chat).param("u", me).query(Boolean.class).single();
    }

    /** One person's counted actions of one kind are serialized, so a limit cannot be beaten by two calls at once. */
    private void lockPerson(String kind, UUID me) {
        db.sql("select pg_advisory_xact_lock(hashtextextended(:k, 0))").param("k", kind + ":" + me).query((rs, i) -> 1).list();
    }
}
