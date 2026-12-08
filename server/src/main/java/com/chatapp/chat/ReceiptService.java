package com.chatapp.chat;

import com.chatapp.chat.Api.Cursors;
import com.chatapp.chat.Members.Cursor;
import com.chatapp.chat.Members.Own;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

/**
 * Delivered and read cursors. One transaction per call that only locks the caller's own member row; a call that would
 * change nothing writes nothing and announces nothing, so a client sending every few milliseconds costs one cheap
 * transaction each. Values only go up (max of old and new, so request order does not matter), are cut to the chat's
 * newest seq, and read lifts delivered.
 */
@Service
class ReceiptService {

    private final JdbcClient db;
    private final Members members;
    private final MessageService messages;
    private final TransactionTemplate tx;

    ReceiptService(JdbcClient db, Members members, MessageService messages, TransactionTemplate tx) {
        this.db = db;
        this.members = members;
        this.messages = messages;
        this.tx = tx;
    }

    /** A null value means "leave that counter". Returns the caller's cursors as stored. 403 once they left. */
    Cursors update(UUID me, UUID chat, Long delivered, Long read) {
        ReceiptsChanged[] event = new ReceiptsChanged[1];
        Cursors out = tx.execute(s -> {
            Own o = members.lockOwn(chat, me);
            if (o.leftAtSeq() != null) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You left this chat");
            }
            long newRead = read == null ? o.read() : Math.max(o.read(), Math.min(read, o.lastSeq()));
            long newDelivered = Math.max(Math.max(o.delivered(), newRead), delivered == null ? 0 : Math.min(delivered, o.lastSeq()));
            if (newRead == o.read() && newDelivered == o.delivered()) {
                return new Cursors(o.delivered(), o.read());
            }
            db.sql("update public.conversation_members set delivered_seq = :d, read_seq = :r where conversation_id = :c and user_id = :u")
                    .param("d", newDelivered).param("r", newRead).param("c", chat).param("u", me).update();
            boolean readMoved = newRead != o.read(), deliveredMoved = newDelivered != o.delivered();
            long lo = readMoved && deliveredMoved ? Math.min(o.read(), o.delivered()) : readMoved ? o.read() : o.delivered();
            event[0] = new ReceiptsChanged(chat, me, newDelivered, newRead, unread(chat, me, newRead), ticksFor(chat, me, lo, deliveredMoved ? newDelivered : newRead));
            return new Cursors(newDelivered, newRead);
        });
        if (event[0] != null) {
            messages.publish(event[0]);
        }
        return out;
    }

    /** Same rule as the chat list's unread_count: other people's visible, undeleted, non-system messages past read_seq. */
    private long unread(UUID chat, UUID me, long read) {
        return db.sql("select count(*) from public.messages x join public.conversation_members me on me.conversation_id = x.conversation_id and me.user_id = :me"
                        + " where x.conversation_id = :c and x.seq > :r and " + Members.sees("x.seq", "me")
                        + " and x.deleted_at is null and x.sender_id <> :me and x.kind <> 'system'")
                .param("me", me).param("c", chat).param("r", read).query(Long.class).single();
    }

    /**
     * Who has a message in (lo, hi] that the caller may see, sent after the caller joined, and is still in the chat: only they show ticks that moved.
     * More than FANOUT_MAX of them means a big chat: nobody is pushed, they fetch.
     */
    private List<UUID> ticksFor(UUID chat, UUID me, long lo, long hi) {
        List<UUID> ids = db.sql("select distinct x.sender_id from public.messages x"
                        + " join public.conversation_members me on me.conversation_id = x.conversation_id and me.user_id = :me"
                        + " join public.conversation_members s on s.conversation_id = x.conversation_id and s.user_id = x.sender_id and s.left_at_seq is null"
                        + " where x.conversation_id = :c and x.created_at > me.joined_at and x.seq > :lo and x.seq <= :hi and " + Members.sees("x.seq", "me")
                        + " and x.deleted_at is null and x.kind <> 'system' and x.sender_id <> :me limit " + (GroupService.FANOUT_MAX + 1))
                .param("me", me).param("c", chat).param("lo", lo).param("hi", hi).query(UUID.class).list();
        return ids.size() > GroupService.FANOUT_MAX ? List.of() : ids;
    }

    /**
     * The tick of a message by someone else, from the other members: "delivered" or "read" once every other member who is
     * still in and who had joined before it was sent ({@code sentAt} after their joined_at; adding someone later, or bringing someone back, never changes older ticks) has passed it, else "sent" (also when nobody counts). The website uses
     * this same rule on live events, with each member's cursors and joined_at from GET /conversations/{id}.
     */
    static String status(Instant sentAt, long seq, List<Cursor> others) {
        boolean any = false, delivered = true, read = true;
        for (Cursor c : others) {
            if (sentAt.isAfter(c.joinedAt())) {
                any = true;
                delivered &= c.delivered() >= seq;
                read &= c.read() >= seq;
            }
        }
        return !any || !delivered ? "sent" : read ? "read" : "delivered";
    }
}
