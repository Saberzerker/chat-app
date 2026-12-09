package com.chatapp.chat;

import com.chatapp.chat.Members.Locked;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

/**
 * Copies one message into 1 to 5 chats. Every destination is checked before anything is sent; then each copy is its own
 * transaction, saved under the destination's client_id, so repeating a half-done request finishes it without duplicates.
 * The copy is a new message by the forwarder (new seq, no reply links, no reactions); its files are new rows on the same
 * stored file. A forward of a forward keeps the first sender as its origin.
 */
@Service
class ForwardService {

    static final int MAX_DESTINATIONS = 5;

    /** Exactly one of conversationId and userId (a person: the 1-1 with them, made if missing). */
    record Destination(UUID conversationId, UUID userId, UUID clientId) {}

    record Forwarded(List<Message> messages, boolean created) {}

    private record Resolved(UUID chat, UUID userToStart, UUID clientId) {}

    private final JdbcClient db;
    private final Members members;
    private final MessageService messages;
    private final ConversationService conversations;
    private final TransactionTemplate tx;
    private final MessageLinks links;
    private final AttachmentService attachments;
    private final com.chatapp.sandbox.Wall wall;

    ForwardService(JdbcClient db, Members members, MessageService messages, ConversationService conversations, TransactionTemplate tx, MessageLinks links,
            AttachmentService attachments, com.chatapp.sandbox.Wall wall) {
        this.wall = wall;
        this.attachments = attachments;
        this.db = db;
        this.members = members;
        this.messages = messages;
        this.conversations = conversations;
        this.tx = tx;
        this.links = links;
    }

    Forwarded forward(UUID me, UUID source, List<Destination> destinations) {
        if (destinations.isEmpty() || destinations.size() > MAX_DESTINATIONS
                || destinations.stream().map(Destination::clientId).distinct().count() != destinations.size()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalid_destinations");
        }
        checkSource(me, source, false);
        List<Resolved> targets = new ArrayList<>();
        Set<Object> seen = new HashSet<>();
        for (Destination d : destinations) {
            Resolved r = resolve(me, d);
            if (!seen.add(r.chat() != null ? r.chat() : r.userToStart())) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalid_destinations");
            }
            targets.add(r);
        }
        List<Message> out = new ArrayList<>();
        boolean any = false;
        for (Resolved r : targets) {
            UUID chat = r.chat() != null ? r.chat() : conversations.startDirect(me, r.userToStart()).conversation().id();
            Sent one;
            try {
                one = tx.execute(s -> copy(me, source, chat, r.clientId()));
            } catch (DuplicateKeyException e) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "client_id already used");
            }
            if (one.created) {
                any = true;
                messages.publish(new MessageCreated(one.message, one.memberIds));
            }
            out.add(one.message);
        }
        return new Forwarded(links.fill(me, attachments.withFiles(out)), any);
    }

    private record Sent(Message message, boolean created, List<UUID> memberIds) {}

    /** The source as the caller may forward it. forShare: also holds the row so an erase waits for this copy (then keeps the shared file). */
    private Message checkSource(UUID me, UUID id, boolean forShare) {
        Message m = db.sql("select x.*, c.type as chat_type, me.left_at_seq is not null as left_chat from public.messages x join public.conversations c on c.id = x.conversation_id"
                        + " join public.conversation_members me on me.conversation_id = x.conversation_id and me.user_id = :me where x.id = :id and "
                        + Members.sees("x.seq", "me") + (forShare ? " for share of x" : ""))
                .param("me", me).param("id", id).query((rs, i) -> rs.getBoolean("left_chat") ? left() : rs.getString("chat_type").equals("secret") ? secret() : MessageService.message(rs, i)).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if ("system".equals(m.kind())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "cannot_forward");
        }
        if (m.deletedAt() != null) {
            throw new ResponseStatusException(HttpStatus.GONE, "message_unavailable");
        }
        return m;
    }

    /** Someone who left (or was removed) forwards nothing from that chat, even what they saw before. */
    private static Message left() {
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You left this chat");
    }

    private static Message secret() {
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "cannot_forward");
    }

    private Resolved resolve(UUID me, Destination d) {
        if (d.conversationId() != null) {
            String type = db.sql("select c.type from public.conversations c join public.conversation_members m on m.conversation_id = c.id and m.user_id = :me"
                            + " where c.id = :c").param("me", me).param("c", d.conversationId()).query(String.class).optional()
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
            if ("secret".equals(type)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "cannot_forward");
            }
            if (db.sql("select left_at_seq is not null from public.conversation_members where conversation_id = :c and user_id = :me")
                    .param("c", d.conversationId()).param("me", me).query(Boolean.class).single()) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You left this chat");
            }
            return new Resolved(d.conversationId(), null, d.clientId());
        }
        UUID other = d.userId();
        if (other.equals(me)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalid_destinations");
        }
        wall.require(me, other); // 404 across the wall, even if an old chat joins them, and when the person does not exist
        String key = me.compareTo(other) < 0 ? me + ":" + other : other + ":" + me;
        Optional<UUID> direct = db.sql("select id from public.conversations where direct_key = :k").param("k", key).query(UUID.class).optional();
        if (direct.isPresent()) {
            return new Resolved(direct.get(), null, d.clientId());
        }
        // Only people already met in a chat (not a secret one) where neither has left.
        boolean met = db.sql("""
                select exists (select 1 from public.conversation_members a
                  join public.conversation_members b on b.conversation_id = a.conversation_id and b.user_id = :o and b.left_at_seq is null
                  join public.conversations c on c.id = a.conversation_id and c.type <> 'secret'
                  where a.user_id = :me and a.left_at_seq is null)""").param("me", me).param("o", other).query(Boolean.class).single();
        if (!met) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "not_connected");
        }
        return new Resolved(null, other, d.clientId());
    }

    private Sent copy(UUID me, UUID source, UUID chat, UUID clientId) {
        Locked l = members.lock(chat, me).active();
        Optional<Message> existing = db.sql("select * from public.messages where sender_id = :u and client_id = :id")
                .param("u", me).param("id", clientId).query(MessageService::message).optional();
        if (existing.isPresent()) {
            if (existing.get().conversationId().equals(chat)) {
                return new Sent(existing.get(), false, List.of());
            }
            throw new ResponseStatusException(HttpStatus.CONFLICT, "client_id already used");
        }
        Message src = checkSource(me, source, true);
        UUID fromUser = src.forwardedFromUserId() != null ? src.forwardedFromUserId() : src.senderId();
        UUID fromChat = src.forwardedFromConversationId() != null ? src.forwardedFromConversationId() : src.conversationId();
        Message saved = messages.append(chat, me, clientId, src.kind(), src.content(), null, null, fromUser, fromChat);
        db.sql("""
                insert into public.attachments (uploaded_by, message_id, kind, path, thumbnail_path, file_name, mime_type, size_bytes, width, height, duration_ms)
                select uploaded_by, :m, kind, path, thumbnail_path, file_name, mime_type, size_bytes, width, height, duration_ms
                from public.attachments where message_id = :src""").param("m", saved.id()).param("src", source).update();
        return new Sent(saved, true, members.recipients(chat, saved.seq()));
    }
}
