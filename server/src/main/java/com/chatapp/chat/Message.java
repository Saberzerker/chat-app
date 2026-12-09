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
 * replyToId/threadRootId: the quoted message and the first message of the thread (null for a message that replies to nothing).
 * forwardedFromUserId/forwardedFromConversationId: where a forwarded copy came from (null otherwise). The ids are always set
 * as saved; replyTo (the quote) and forwardedFrom (names for the label) are filled per reader in message lists and answers,
 * never in announced events.
 */
public record Message(UUID id, UUID conversationId, UUID senderId, long seq, UUID clientId, String kind, String content, Instant createdAt,
        String status, Instant editedAt, Instant deletedAt, Long changedSeq, List<Attachment> attachments, UUID replyToId, UUID threadRootId,
        UUID forwardedFromUserId, UUID forwardedFromConversationId, Quote replyTo, Origin forwardedFrom) {

    /** One file of a message. hasThumbnail: GET /attachments/{id}?thumbnail=true works. */
    public record Attachment(UUID id, String kind, String fileName, String mimeType, long sizeBytes, Integer width, Integer height,
            Integer durationMs, boolean hasThumbnail) {}

    /** The quoted message: content cut to 200 characters, null once erased (deleted = true); attachment = its first file. */
    public record Quote(UUID id, UUID senderId, String kind, String content, boolean deleted, Attachment attachment) {}

    /** Label of a forwarded copy: the original sender's name, and the original chat's name (null for a 1-1). */
    public record Origin(String displayName, String conversationName) {}

    public Message(UUID id, UUID conversationId, UUID senderId, long seq, UUID clientId, String kind, String content, Instant createdAt) {
        this(id, conversationId, senderId, seq, clientId, kind, content, createdAt, null, null, null, null);
    }

    Message(UUID id, UUID conversationId, UUID senderId, long seq, UUID clientId, String kind, String content, Instant createdAt,
            String status, Instant editedAt, Instant deletedAt, Long changedSeq) {
        this(id, conversationId, senderId, seq, clientId, kind, content, createdAt, status, editedAt, deletedAt, changedSeq, List.of(),
                null, null, null, null, null, null);
    }

    Message withStatus(String s) {
        return new Message(id, conversationId, senderId, seq, clientId, kind, content, createdAt, s, editedAt, deletedAt, changedSeq, attachments,
                replyToId, threadRootId, forwardedFromUserId, forwardedFromConversationId, replyTo, forwardedFrom);
    }

    Message withAttachments(List<Attachment> a) {
        return new Message(id, conversationId, senderId, seq, clientId, kind, content, createdAt, status, editedAt, deletedAt, changedSeq, a,
                replyToId, threadRootId, forwardedFromUserId, forwardedFromConversationId, replyTo, forwardedFrom);
    }

    Message withLinks(Quote q, Origin o) {
        return new Message(id, conversationId, senderId, seq, clientId, kind, content, createdAt, status, editedAt, deletedAt, changedSeq, attachments,
                replyToId, threadRootId, forwardedFromUserId, forwardedFromConversationId, q, o);
    }
}
