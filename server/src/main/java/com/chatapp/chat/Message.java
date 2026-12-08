package com.chatapp.chat;

import java.time.Instant;
import java.util.UUID;

/** A saved text message. The same JSON is used in every response and in what S2-4 announces. */
public record Message(UUID id, UUID conversationId, UUID senderId, long seq, UUID clientId, String kind, String content, Instant createdAt) {}
