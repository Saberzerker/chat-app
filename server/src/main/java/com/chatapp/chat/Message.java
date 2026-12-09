package com.chatapp.chat;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * A saved message. The same JSON is used in every response and in what S2-4 announces. status ("sent", "delivered" or
 * "read") is filled only in GET /messages, on the caller's own non-system messages; null everywhere else. editedAt is set
 * once the text was edited; deletedAt once it was erased (content is then null); changedSeq (the chat's change counter at the
 * last edit or delete) is null while it was never changed. attachments: the files of a "media" message (empty otherwise, and
 * empty in chat-list previews); only metadata, the bytes are fetched with GET /attachments/{id}.
 */
public record Message(UUID id, UUID conversationId, UUID senderId, long seq, UUID clientId, String kind, String content, Instant createdAt,
        String status, Instant editedAt, Instant deletedAt, Long changedSeq, List<Attachment> attachments) {

    /** One file of a message. hasThumbnail: GET /attachments/{id}?thumbnail=true works. */
    public record Attachment(UUID id, String kind, String fileName, String mimeType, long sizeBytes, Integer width, Integer height,
            Integer durationMs, boolean hasThumbnail) {}

    public Message(UUID id, UUID conversationId, UUID senderId, long seq, UUID clientId, String kind, String content, Instant createdAt) {
        this(id, conversationId, senderId, seq, clientId, kind, content, createdAt, null, null, null, null, List.of());
    }

    Message(UUID id, UUID conversationId, UUID senderId, long seq, UUID clientId, String kind, String content, Instant createdAt,
            String status, Instant editedAt, Instant deletedAt, Long changedSeq) {
        this(id, conversationId, senderId, seq, clientId, kind, content, createdAt, status, editedAt, deletedAt, changedSeq, List.of());
    }

    Message withStatus(String s) {
        return new Message(id, conversationId, senderId, seq, clientId, kind, content, createdAt, s, editedAt, deletedAt, changedSeq, attachments);
    }

    Message withAttachments(List<Attachment> a) {
        return new Message(id, conversationId, senderId, seq, clientId, kind, content, createdAt, status, editedAt, deletedAt, changedSeq, a);
    }
}
