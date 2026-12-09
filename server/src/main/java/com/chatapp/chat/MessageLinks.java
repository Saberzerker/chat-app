package com.chatapp.chat;

import com.chatapp.chat.Message.Origin;
import com.chatapp.chat.Message.Quote;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * Fills in, per reader, what a reply quotes and who a forward came from. A quote is shown only if the reader's own window
 * holds the quoted message (a member added later under closed history gets none); never put its result in an announced event.
 */
@Component
class MessageLinks {

    static final int QUOTE_CHARS = 200;

    private final JdbcClient db;
    private final AttachmentService attachments;

    MessageLinks(JdbcClient db, AttachmentService attachments) {
        this.db = db;
        this.attachments = attachments;
    }

    List<Message> fill(UUID me, List<Message> messages) {
        List<UUID> parents = messages.stream().map(Message::replyToId).filter(java.util.Objects::nonNull).distinct().toList();
        List<UUID> origins = messages.stream().map(Message::forwardedFromUserId).filter(java.util.Objects::nonNull).distinct().toList();
        if (parents.isEmpty() && origins.isEmpty()) {
            return messages;
        }
        Map<UUID, Quote> quotes = new HashMap<>();
        if (!parents.isEmpty()) {
            List<Message> found = db.sql("select x.* from public.messages x join public.conversation_members me on me.conversation_id = x.conversation_id"
                            + " and me.user_id = :me where x.id in (:ids) and " + Members.sees("x.seq", "me"))
                    .param("me", me).param("ids", parents).query(MessageService::message).list();
            for (Message p : attachments.withFiles(found)) {
                boolean gone = p.deletedAt() != null;
                String text = gone || p.content() == null ? null : p.content().codePointCount(0, p.content().length()) <= QUOTE_CHARS
                        ? p.content() : p.content().substring(0, p.content().offsetByCodePoints(0, QUOTE_CHARS));
                quotes.put(p.id(), new Quote(p.id(), p.senderId(), p.kind(), text, gone, p.attachments().isEmpty() ? null : p.attachments().get(0)));
            }
        }
        Map<String, Origin> labels = new HashMap<>();
        for (Message m : messages) {
            if (m.forwardedFromUserId() != null) {
                labels.computeIfAbsent(m.forwardedFromUserId() + "/" + m.forwardedFromConversationId(), k -> db.sql(
                        "select (select display_name from public.profiles where id = :u), (select name from public.conversations where id = :c)")
                        .param("u", m.forwardedFromUserId()).param("c", m.forwardedFromConversationId())
                        .query((rs, i) -> new Origin(rs.getString(1), rs.getString(2))).single());
            }
        }
        return messages.stream().map(m -> m.withLinks(quotes.get(m.replyToId()),
                m.forwardedFromUserId() == null ? null : labels.get(m.forwardedFromUserId() + "/" + m.forwardedFromConversationId()))).toList();
    }

    Message fill(UUID me, Message m) {
        return fill(me, List.of(m)).get(0);
    }
}
