package com.chatapp.chat;

import com.chatapp.chat.Api.Changes;
import com.chatapp.chat.Members.Locked;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

/**
 * Edit and erase. Both take Members.lock like a send does (conversation row first), so they queue with sends, leaves and
 * each other, and every change gets the next change_seq in commit order. A message that cannot be seen is 404, same as
 * one that does not exist.
 */
@Service
class MessageChangeService {

    /** Counted from the message's created_at by the database clock. */
    private static final String IN_TIME = "x.created_at > clock_timestamp() - interval '1 hour'";
    private static final int PAGE = MessageService.PAGE_SIZE;

    private record Row(Message message, boolean inTime) {}

    private final JdbcClient db;
    private final Members members;
    private final MessageService messages;
    private final TransactionTemplate tx;
    private final AttachmentService attachments;
    private final MessageLinks links;
    private final Mentions mentions;

    MessageChangeService(JdbcClient db, Members members, MessageService messages, TransactionTemplate tx, AttachmentService attachments, MessageLinks links, Mentions mentions) {
        this.mentions = mentions;
        this.links = links;
        this.attachments = attachments;
        this.db = db;
        this.members = members;
        this.messages = messages;
        this.tx = tx;
    }

    /** The sender, text only, within an hour, not after leaving. Same text: nothing changes. Returns the message as it is now. */
    Message edit(UUID me, UUID id, String content) {
        MessageChanged[] event = new MessageChanged[1];
        UUID[] chatOf = new UUID[1];
        Message out = tx.execute(s -> {
            UUID chat = chatOf(id);
            chatOf[0] = chat;
            Locked l = members.lock(chat, me);
            Row r = visible(chat, me, id);
            Message m = r.message();
            if (m.deletedAt() != null) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND);
            }
            if ("system".equals(m.kind()) || !m.senderId().equals(me)) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You cannot edit this message");
            }
            l.active();
            if (!"text".equals(m.kind())) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Only text can be edited");
            }
            if (!r.inTime()) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Messages can only be edited for an hour");
            }
            if (content.equals(m.content())) {
                return m;
            }
            long cs = bump(chat);
            Message saved = db.sql("update public.messages set content = :t, edited_at = clock_timestamp(), changed_seq = :cs where id = :id returning *")
                    .param("t", content).param("cs", cs).param("id", id).query(MessageService::message).single();
            mentions.record(chat, id, me, content); // an edit never notifies anyone new
            event[0] = new MessageChanged(chat, id, saved.seq(), false, content, saved.editedAt(), null, cs, members.activeRecipients(chat, saved.seq()));
            return saved;
        });
        if (event[0] != null) {
            messages.forget(chatOf[0]);
            messages.publish(event[0]);
        }
        return links.fill(me, out);
    }

    /** The sender (even after leaving), or an active admin of a group or repo room. The row stays, the text is gone. Twice is harmless. */
    void delete(UUID me, UUID id) {
        MessageChanged[] event = new MessageChanged[1];
        tx.executeWithoutResult(s -> {
            UUID chat = chatOf(id);
            Locked l = members.lock(chat, me);
            Message m = visible(chat, me, id).message();
            boolean roomAdmin = l.admin() && ("group".equals(l.type()) || "repo".equals(l.type()));
            if ("system".equals(m.kind()) || !(m.senderId().equals(me) || roomAdmin)) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You cannot delete this message");
            }
            if (m.deletedAt() != null) {
                return;
            }
            long cs = bump(chat);
            Message saved = db.sql("""
                    update public.messages set content = null, ciphertext = null, has_link = false, has_code = false,
                           deleted_at = clock_timestamp(), changed_seq = :cs where id = :id returning *""")
                    .param("cs", cs).param("id", id).query(MessageService::message).single();
            mentions.erase(id);
            event[0] = new MessageChanged(chat, id, saved.seq(), true, null, null, saved.deletedAt(), cs, members.recipients(chat, saved.seq()));
        });
        // After the commit, and also on a repeat: the files go (unless a forward still uses them), and a failed removal is retried.
        attachments.purge(id);
        if (event[0] != null) {
            messages.forget(event[0].conversationId());
            messages.publish(event[0]);
        }
    }

    /**
     * Edited and erased messages with a change number after {@code since}, oldest change first, 50 at a time. changeSeq is
     * where to ask from next: the last one returned while there is more, else the chat's counter as read before the messages.
     */
    Changes changes(UUID me, UUID chat, long since) {
        long cs = db.sql("select c.change_seq from public.conversations c join public.conversation_members me on me.conversation_id = c.id"
                        + " and me.user_id = :me where c.id = :c").param("me", me).param("c", chat).query(Long.class).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        List<Message> rows = db.sql("select x.* from public.messages x join public.conversation_members me on me.conversation_id = x.conversation_id"
                        + " and me.user_id = :me where x.conversation_id = :c and x.changed_seq > :since and x.changed_seq <= :cs and "
                        + Members.sees("x.seq", "me") + " and (me.left_at_seq is null or x.deleted_at is not null)"
                        + " order by x.changed_seq limit " + (PAGE + 1))
                .param("me", me).param("c", chat).param("since", since).param("cs", cs).query(MessageService::message).list();
        boolean more = rows.size() > PAGE;
        List<Message> page = more ? rows.subList(0, PAGE) : rows;
        return new Changes(links.fill(me, attachments.withFiles(page)), more, more ? page.get(PAGE - 1).changedSeq() : Math.max(cs, since));
    }

    private UUID chatOf(UUID message) {
        return db.sql("select conversation_id from public.messages where id = :id").param("id", message).query(UUID.class).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    /** The message, if the caller's window holds it (read after the lock, so it is the current version). */
    private Row visible(UUID chat, UUID me, UUID id) {
        return db.sql("select x.*, " + IN_TIME + " as in_time from public.messages x join public.conversation_members me"
                        + " on me.conversation_id = x.conversation_id and me.user_id = :me where x.id = :id and " + Members.sees("x.seq", "me"))
                .param("me", me).param("id", id)
                .query((rs, i) -> new Row(MessageService.message(rs, i), rs.getBoolean("in_time"))).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    /** The caller holds the conversation lock. */
    private long bump(UUID chat) {
        return db.sql("update public.conversations set change_seq = change_seq + 1 where id = :c returning change_seq")
                .param("c", chat).query(Long.class).single();
    }
}
