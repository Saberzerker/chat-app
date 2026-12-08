package com.chatapp.chat;

import java.util.UUID;

/** Someone started or stopped typing. Not saved anywhere; RealtimeAnnouncer relays it to {@code chat:{id}} as event {@code typing}. */
public record TypingChanged(UUID conversationId, UUID userId, boolean typing) {}
