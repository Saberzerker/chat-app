package com.chatapp.chat;

import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/** "View thread": the root and every reply under it, oldest first, only what the caller's window holds. Erased messages stay (content null) so the chain is whole. */
@Service
class ThreadService {

    /** root is null when the caller's window starts after the root (a member added later under closed history). */
    record Thread(Message root, List<Message> messages, boolean hasMore) {}

    private final JdbcClient db;
    private final AttachmentService attachments;
    private final MessageLinks links;

    ThreadService(JdbcClient db, AttachmentService attachments, MessageLinks links) {
        this.db = db;
        this.attachments = attachments;
        this.links = links;
    }

    /** {@code id} may be the root or any reply of the thread. 404 when the caller cannot see it. replies after seq {@code after}, 50 at a time. */
    Thread thread(UUID me, UUID id, long after) {
        UUID root = db.sql("select coalesce(x.thread_root_id, x.id) from public.messages x join public.conversation_members me"
                        + " on me.conversation_id = x.conversation_id and me.user_id = :me where x.id = :id and " + Members.sees("x.seq", "me"))
                .param("me", me).param("id", id).query(UUID.class).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        String from = " from public.messages x join public.conversation_members me on me.conversation_id = x.conversation_id and me.user_id = :me where ";
        List<Message> first = after > 0 ? List.of() : db.sql("select x.*" + from + "x.id = :root and " + Members.sees("x.seq", "me"))
                .param("me", me).param("root", root).query(MessageService::message).list();
        List<Message> rows = db.sql("select x.*" + from + "x.thread_root_id = :root and x.seq > :after and " + Members.sees("x.seq", "me")
                        + " order by x.seq limit " + (MessageService.PAGE_SIZE + 1))
                .param("me", me).param("root", root).param("after", after).query(MessageService::message).list();
        boolean more = rows.size() > MessageService.PAGE_SIZE;
        List<Message> shown = links.fill(me, attachments.withFiles(rows.subList(0, Math.min(rows.size(), MessageService.PAGE_SIZE))));
        return new Thread(first.isEmpty() ? null : links.fill(me, attachments.withFiles(first.get(0))), shown, more);
    }
}
