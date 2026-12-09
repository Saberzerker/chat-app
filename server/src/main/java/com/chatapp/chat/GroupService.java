package com.chatapp.chat;

import com.chatapp.chat.Api.Conversation;
import com.chatapp.chat.Members.Locked;
import com.chatapp.profile.ProfileService;
import com.chatapp.sandbox.Wall;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

/**
 * Group chats. Every change runs in one transaction that first takes the conversation lock (Members.lock), the same
 * lock a message send takes, so a change and a send never overlap: left_at_seq and history_from_seq are exact, and
 * the list of people to tell is read in the same transaction that saved the message. Events go out after the commit.
 * Each change also posts a system message (kind `system`, content = small JSON with an `event`) that arrives like any message.
 */
@Service
class GroupService {

    static final int MAX_NAME = 100;
    /** People per add (and at creation). */
    static final int MAX_ADD = 50;
    static final int MAX_MEMBERS = 256;
    /** Above this many members nobody is pushed to: they fetch (design: large groups use fan-out on read). */
    static final int FANOUT_MAX = 100;

    private final JdbcClient db;
    private final Members members;
    private final MessageService messages;
    private final ConversationService conversations;
    private final ProfileService profiles;
    private final TransactionTemplate tx;
    private final GroupPhotoService photos;
    private final JsonMapper json;
    private final Wall wall;

    GroupService(JdbcClient db, Members members, MessageService messages, ConversationService conversations,
            ProfileService profiles, TransactionTemplate tx, JsonMapper json, Wall wall, GroupPhotoService photos) {
        this.photos = photos;
        this.db = db;
        this.members = members;
        this.messages = messages;
        this.conversations = conversations;
        this.profiles = profiles;
        this.tx = tx;
        this.json = json;
        this.wall = wall;
    }

    /** Runs the change in a transaction, then publishes what it collected. A failure rolls everything back and publishes nothing. */
    void run(Function<List<Object>, Void> change) {
        List<Object> events = new ArrayList<>();
        tx.execute(s -> change.apply(events));
        events.forEach(messages::publish);
    }

    Conversation create(UUID me, String name, List<UUID> userIds, boolean historyOpen, String description, String photoPath) {
        profiles.ensureExists(me);
        Set<UUID> others = new LinkedHashSet<>(userIds);
        others.remove(me);
        UUID[] chat = new UUID[1];
        run(events -> {
            if (!others.isEmpty()) {
                wall.requireAll(me, others); // 404 for anyone on the other side of the wall or missing
            }
            chat[0] = db.sql("insert into public.conversations (type, name, history_open, created_by, description, avatar_path) values ('group', :n, :h, :me, :d, :a) returning id")
                    .param("n", name).param("h", historyOpen).param("me", me).param("d", blankToNull(description), java.sql.Types.VARCHAR).param("a", photoPath, java.sql.Types.VARCHAR).query(UUID.class).single();
            db.sql("insert into public.conversation_members (conversation_id, user_id, role, joined_at) values (:c, :u, 'admin', clock_timestamp())").param("c", chat[0]).param("u", me).update();
            for (UUID u : others) {
                db.sql("insert into public.conversation_members (conversation_id, user_id, joined_at) values (:c, :u, clock_timestamp())").param("c", chat[0]).param("u", u).update();
            }
            post(events, chat[0], me, "created", Map.of("actor_id", me, "name", name, "user_ids", others));
            Set<UUID> everyone = new LinkedHashSet<>(others);
            everyone.add(me);
            changed(events, chat[0], "created", everyone);
            return null;
        });
        return conversations.get(me, chat[0]);
    }

    /**
     * Name, history_open, description ("" clears it) and/or photo (photoPath: a verified new one; removePhoto: none). A value equal to
     * the current one changes nothing and posts nothing. Only a rename posts a system message; description and photo changes send chat.updated.
     */
    Conversation update(UUID me, UUID chat, String name, Boolean historyOpen, String description, String photoPath, boolean removePhoto) {
        String[] oldPhoto = new String[1];
        run(events -> {
            Locked l = members.lock(chat, me).group().requireAdmin();
            boolean rename = name != null && !name.equals(l.name());
            boolean reopen = historyOpen != null && historyOpen != l.historyOpen();
            var now = db.sql("select description, avatar_path from public.conversations where id = :c").param("c", chat)
                    .query((rs, i) -> new String[] {rs.getString(1), rs.getString(2)}).single();
            boolean describe = description != null && !java.util.Objects.equals(blankToNull(description), now[0]);
            boolean repic = photoPath != null || removePhoto && now[1] != null;
            if (rename) {
                db.sql("update public.conversations set name = :n where id = :c").param("n", name).param("c", chat).update();
                post(events, chat, me, "renamed", Map.of("actor_id", me, "name", name));
            }
            if (reopen) {
                db.sql("update public.conversations set history_open = :h where id = :c").param("h", historyOpen).param("c", chat).update();
            }
            if (describe) {
                db.sql("update public.conversations set description = :d where id = :c").param("d", blankToNull(description), java.sql.Types.VARCHAR).param("c", chat).update();
            }
            if (repic) {
                db.sql("update public.conversations set avatar_path = :a where id = :c").param("a", photoPath, java.sql.Types.VARCHAR).param("c", chat).update();
                oldPhoto[0] = now[1];
            }
            if (rename || reopen || describe || repic) {
                changed(events, chat, rename ? "renamed" : reopen ? "history_open" : describe ? "description" : "photo", Set.of(me));
            }
            return null;
        });
        if (oldPhoto[0] != null) {
            photos.delete(oldPhoto[0]);
        }
        return conversations.get(me, chat);
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.strip();
    }

    /** People already in are skipped, so adding twice is harmless. Nobody is added unless every id has a profile. */
    Conversation add(UUID me, UUID chat, List<UUID> userIds) {
        run(events -> {
            addLocked(events, chat, me, members.lock(chat, me).group().requireAdmin(), new LinkedHashSet<>(userIds));
            return null;
        });
        return conversations.get(me, chat);
    }

    /** The adding itself, for a caller that holds the conversation lock as an active admin (an admin's add, or approving a join request). */
    void addLocked(List<Object> events, UUID chat, UUID me, Locked l, Set<UUID> wanted) {
        wall.requireAll(me, wanted); // 404 across the wall or for nobody (also covers approving a join request)
        List<UUID> active = db.sql("select user_id from public.conversation_members where conversation_id = :c and left_at_seq is null and user_id in (:ids)")
                .param("c", chat).param("ids", wanted).query(UUID.class).list();
        wanted.removeAll(active);
        if (wanted.isEmpty()) {
            return;
        }
        long now = db.sql("select count(*) from public.conversation_members where conversation_id = :c and left_at_seq is null")
                .param("c", chat).query(Long.class).single();
        if (now + wanted.size() > MAX_MEMBERS) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "A group has at most " + MAX_MEMBERS + " members");
        }
        Message m = save(chat, me, "added", Map.of("actor_id", me, "user_ids", wanted));
        // Closed history: they see from this message on. Open: new people from the start; someone coming back keeps the
        // window they had (one window cannot also hide just the time they were away, so a returner under closed
        // history starts again at this message). Nothing older counts as unread.
        for (UUID u : wanted) {
            db.sql("""
                    insert into public.conversation_members (conversation_id, user_id, history_from_seq, read_seq, delivered_seq, joined_at)
                    values (:c, :u, case when :open then 1 else :s end, :s, :s, clock_timestamp())
                    on conflict (conversation_id, user_id) do update set role = 'member', left_at_seq = null, hidden_at = null, joined_at = clock_timestamp(),
                        read_seq = :s, delivered_seq = :s,
                        history_from_seq = case when :open then conversation_members.history_from_seq else :s end""")
                    .param("c", chat).param("u", u).param("open", l.historyOpen()).param("s", m.seq()).update();
        }
        tell(events, m);
        Set<UUID> affected = new LinkedHashSet<>(wanted);
        affected.add(me);
        changed(events, chat, "added", affected);
    }

    Conversation setRole(UUID me, UUID chat, UUID target, String role) {
        run(events -> {
            members.lock(chat, me).group().requireAdmin();
            var t = db.sql("select role, left_at_seq from public.conversation_members where conversation_id = :c and user_id = :u")
                    .param("c", chat).param("u", target).query((rs, i) -> new Object[] {rs.getString(1), rs.getObject(2, Long.class)}).optional();
            if (t.isEmpty() || t.get()[1] != null) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND);
            }
            if (role.equals(t.get()[0])) {
                return null;
            }
            if (role.equals("member") && activeAdmins(chat, target) == 0) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "A group needs an admin");
            }
            db.sql("update public.conversation_members set role = :r where conversation_id = :c and user_id = :u")
                    .param("r", role).param("c", chat).param("u", target).update();
            String event = role.equals("admin") ? "made_admin" : "admin_removed";
            post(events, chat, me, event, Map.of("actor_id", me, "user_id", target));
            changed(events, chat, event, ids(me, target));
            return null;
        });
        return conversations.get(me, chat);
    }

    /**
     * Leave (target is the caller) or remove (an admin removes someone). Doing it again changes nothing. When the last
     * admin goes, the longest-standing member who stays becomes admin.
     */
    void remove(UUID me, UUID chat, UUID target) {
        run(events -> {
            remove(events, me, chat, target, members.lock(chat, me).group());
            return null;
        });
    }

    /**
     * "Delete chat", for the caller only. A group or repo room is left first (the usual leave, with its message and admin
     * hand-over). Then everything up to now is cleared and the chat leaves their list; a 1-1 comes back with the next message.
     */
    void deleteForMe(UUID me, UUID chat) {
        run(events -> {
            Locked l = members.lock(chat, me);
            if ("group".equals(l.type()) || "repo".equals(l.type())) {
                remove(events, me, chat, me, l);
            }
            Long leftAt = db.sql("""
                    update public.conversation_members m set cleared_seq = c.last_seq, hidden_at = now() from public.conversations c
                    where c.id = m.conversation_id and m.conversation_id = :c and m.user_id = :u returning m.left_at_seq""")
                    .param("c", chat).param("u", me).query(Long.class).list().get(0); // the lock above proved the row exists
            // The caller's other devices drop it from their list.
            events.add(new ChatChanged(Map.of(me, new ChatChanged.Update(chat, l.type(), "hidden", null, null, leftAt))));
            return null;
        });
    }

    private void remove(List<Object> events, UUID me, UUID chat, UUID target, Locked l) {
        boolean leaving = me.equals(target);
        if (leaving && l.leftAtSeq() != null) {
            return;
        }
        if (!leaving) {
            l.requireAdmin();
        }
        var t = db.sql("select role, left_at_seq from public.conversation_members where conversation_id = :c and user_id = :u")
                .param("c", chat).param("u", target).query((rs, i) -> new Object[] {rs.getString(1), rs.getObject(2, Long.class)}).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (t[1] != null) {
            return;
        }
        Message gone = save(chat, me, leaving ? "left" : "removed", leaving ? Map.of("user_id", me) : Map.of("actor_id", me, "user_id", target));
        db.sql("update public.conversation_members set left_at_seq = :s, role = 'member' where conversation_id = :c and user_id = :u")
                .param("s", gone.seq()).param("c", chat).param("u", target).update();
        tell(events, gone);
        Set<UUID> affected = new LinkedHashSet<>(ids(me, target));
        if ("admin".equals(t[0]) && activeAdmins(chat, target) == 0) {
            members.longestStandingMember(chat).ifPresent(next -> {
                db.sql("update public.conversation_members set role = 'admin' where conversation_id = :c and user_id = :u")
                        .param("c", chat).param("u", next).update();
                post(events, chat, me, "made_admin", Map.of("actor_id", me, "user_id", next));
                affected.add(next);
            });
        }
        changed(events, chat, leaving ? "left" : "removed", affected);
    }

    private static Set<UUID> ids(UUID... ids) {
        return new LinkedHashSet<>(List.of(ids));
    }

    private long activeAdmins(UUID chat, UUID except) {
        return db.sql("select count(*) from public.conversation_members where conversation_id = :c and role = 'admin' and left_at_seq is null and user_id <> :u")
                .param("c", chat).param("u", except).query(Long.class).single();
    }

    /** Saves a system message (needs the conversation lock). The caller then calls tell(), once the member rows are final. */
    private Message save(UUID chat, UUID actor, String event, Map<String, Object> details) {
        Map<String, Object> content = new LinkedHashMap<>();
        content.put("event", event);
        content.putAll(details);
        return messages.append(chat, actor, UUID.randomUUID(), "system", json.writeValueAsString(content));
    }

    /** Queues the announcement of a saved message to everyone whose window holds it, read in this transaction. */
    private void tell(List<Object> events, Message m) {
        events.add(new MessageCreated(m, members.recipients(m.conversationId(), m.seq())));
    }

    void post(List<Object> events, UUID chat, UUID actor, String event, Map<String, Object> details) {
        tell(events, save(chat, actor, event, details));
    }

    /**
     * Queues the chat.updated event: everyone still in, plus the directly affected (a removed person is told, with
     * left_at_seq). Over FANOUT_MAX members only the affected are told.
     */
    void changed(List<Object> events, UUID chat, String reason, Set<UUID> affected) {
        var c = db.sql("select type, name, history_open from public.conversations where id = :c").param("c", chat)
                .query((rs, i) -> new Object[] {rs.getString(1), rs.getString(2), rs.getBoolean(3)}).single();
        record Row(UUID id, Long leftAt) {}
        List<Row> rows = db.sql("select user_id, left_at_seq from public.conversation_members where conversation_id = :c and (left_at_seq is null or user_id in (:a))")
                .param("c", chat).param("a", affected).query((rs, i) -> new Row(rs.getObject(1, UUID.class), rs.getObject(2, Long.class))).list();
        boolean big = rows.stream().filter(r -> r.leftAt() == null).count() > FANOUT_MAX;
        Map<UUID, ChatChanged.Update> updates = new LinkedHashMap<>();
        for (Row r : rows) {
            if (!big || affected.contains(r.id())) {
                updates.put(r.id(), new ChatChanged.Update(chat, (String) c[0], reason, (String) c[1], r.leftAt() == null ? (Boolean) c[2] : null, r.leftAt()));
            }
        }
        events.add(new ChatChanged(updates));
    }
}
