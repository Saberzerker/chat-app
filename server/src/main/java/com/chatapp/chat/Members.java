package com.chatapp.chat;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * The one place that answers "is this user in this chat, and which messages may they see". Every read and write of
 * chat content goes through {@link #sees} or {@link #lock}; nothing else may decide it.
 */
@Component
class Members {

    private final JdbcClient db;

    Members(JdbcClient db) {
        this.db = db;
    }

    /**
     * SQL: message seq {@code seq} is visible to the member row aliased {@code m}. Messages from history_from_seq on, up
     * to left_at_seq once the person left, and only past cleared_seq (what they deleted for themselves). Use it inside the same
     * statement that reads the messages, never from a stale copy.
     */
    static String sees(String seq, String m) {
        return seq + " >= " + m + ".history_from_seq and " + seq + " > " + m + ".cleared_seq and (" + m + ".left_at_seq is null or " + seq + " <= " + m + ".left_at_seq)";
    }

    /** SQL: the chat's name as the member {@code me} (joined to chat {@code c}) may know it: frozen at the last message they could see. */
    static final String NAME_AS_SEEN = """
            case when me.left_at_seq is null then c.name else (
                select s.content::jsonb ->> 'name' from public.messages s
                where s.conversation_id = c.id and s.kind = 'system' and s.seq <= me.left_at_seq
                  and (case when s.kind = 'system' then s.content::jsonb ->> 'event' end) in ('created', 'renamed')
                order by s.seq desc limit 1) end""";

    boolean exists(UUID chat, UUID user) {
        return db.sql("select exists (select 1 from public.conversation_members where conversation_id = :c and user_id = :u)")
                .param("c", chat).param("u", user).query(Boolean.class).single();
    }

    /** The chat as locked, with the caller's own row. leftAtSeq is non-null once they left or were removed. */
    record Locked(String type, String name, boolean historyOpen, String role, Long leftAtSeq) {

        boolean admin() {
            return leftAtSeq == null && "admin".equals(role);
        }

        Locked active() {
            if (leftAtSeq != null) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You left this chat");
            }
            return this;
        }

        /** Groups and repo rooms share their member rules. */
        Locked group() {
            if (!"group".equals(type) && !"repo".equals(type)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Only groups have this");
            }
            return this;
        }

        Locked requireAdmin() {
            if (!admin()) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only admins can do this");
            }
            return this;
        }
    }

    /**
     * Must run inside a transaction. Locks the conversation row (message sends and every membership change take this
     * same lock, one at a time), THEN reads the caller's row in a second statement: a row joined to a locked row
     * would still be the old version if we had waited for the lock. 404 if the caller never belonged.
     */
    Locked lock(UUID chat, UUID me) {
        var c = db.sql("select type, name, history_open from public.conversations where id = :c for update").param("c", chat)
                .query((rs, i) -> new Object[] {rs.getString(1), rs.getString(2), rs.getBoolean(3)}).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        var m = db.sql("select role, left_at_seq from public.conversation_members where conversation_id = :c and user_id = :u")
                .param("c", chat).param("u", me)
                .query((rs, i) -> new Locked((String) c[0], (String) c[1], (Boolean) c[2], rs.getString(1), rs.getObject(2, Long.class)))
                .optional();
        return m.orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    /** The caller's cursors and window end, and the chat's newest seq. */
    record Own(long delivered, long read, Long leftAtSeq, long lastSeq) {}

    /**
     * Must run inside a transaction. Locks only the caller's member row, not the conversation: receipts must not queue
     * behind (or hold up) message sends, and two receipts from one person queue on their own row. A leave takes the same
     * row, so after the wait this sees left_at_seq. last_seq is read without the conversation lock: it only grows, and
     * anything the caller has seen was committed before this statement started. 404 if the caller never belonged.
     */
    Own lockOwn(UUID chat, UUID me) {
        return db.sql("""
                select m.delivered_seq, m.read_seq, m.left_at_seq, c.last_seq from public.conversation_members m
                join public.conversations c on c.id = m.conversation_id
                where m.conversation_id = :c and m.user_id = :u for update of m""")
                .param("c", chat).param("u", me)
                .query((rs, i) -> new Own(rs.getLong(1), rs.getLong(2), rs.getObject(3, Long.class), rs.getLong(4))).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    /** What the sender's ticks depend on: one other member who is still in. */
    record Cursor(java.time.Instant joinedAt, long delivered, long read) {}

    List<Cursor> othersStillIn(UUID chat, UUID me) {
        return db.sql("select joined_at, delivered_seq, read_seq from public.conversation_members where conversation_id = :c and user_id <> :u and left_at_seq is null")
                .param("c", chat).param("u", me).query((rs, i) -> new Cursor(rs.getTimestamp(1).toInstant(), rs.getLong(2), rs.getLong(3))).list();
    }

    /**
     * Who is told about message {@code seq}: everyone whose window holds it, read in the transaction that saved it. Over
     * FANOUT_MAX people the list is empty: big groups fetch instead.
     */
    List<UUID> recipients(UUID chat, long seq) {
        return recipients(chat, seq, false);
    }

    /** Edits carry new text, so people who left must not receive them. Deletes still use {@link #recipients}. */
    List<UUID> activeRecipients(UUID chat, long seq) {
        return recipients(chat, seq, true);
    }

    private List<UUID> recipients(UUID chat, long seq, boolean activeOnly) {
        List<UUID> ids = db.sql("select m.user_id from public.conversation_members m where m.conversation_id = :c and " + sees(":seq", "m")
                        + (activeOnly ? " and m.left_at_seq is null" : "") + " limit " + (GroupService.FANOUT_MAX + 1))
                .param("c", chat).param("seq", seq).query(UUID.class).list();
        return ids.size() > GroupService.FANOUT_MAX ? List.of() : ids;
    }

    Optional<UUID> longestStandingMember(UUID chat) {
        return db.sql("select user_id from public.conversation_members where conversation_id = :c and left_at_seq is null order by joined_at, user_id limit 1")
                .param("c", chat).query(UUID.class).optional();
    }
}
