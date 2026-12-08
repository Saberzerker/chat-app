package com.chatapp.chat;

import java.time.Instant;
import java.util.UUID;

/**
 * A saved message. The same JSON is used in every response and in what S2-4 announces. status ("sent", "delivered" or
 * "read") is filled only in GET /messages, on the caller's own non-system messages; null everywhere else.
 */
public record Message(UUID id, UUID conversationId, UUID senderId, long seq, UUID clientId, String kind, String content, Instant createdAt,
        String status) {

    public Message(UUID id, UUID conversationId, UUID senderId, long seq, UUID clientId, String kind, String content, Instant createdAt) {
        this(id, conversationId, senderId, seq, clientId, kind, content, createdAt, null);
    }

    Message withStatus(String s) {
        return new Message(id, conversationId, senderId, seq, clientId, kind, content, createdAt, s);
    }
}
