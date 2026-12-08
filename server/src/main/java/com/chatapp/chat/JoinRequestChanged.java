package com.chatapp.chat;

import java.util.Set;
import java.util.UUID;

/**
 * Published once, after a join request changed and the change is committed. RealtimeAnnouncer sends the payload as event
 * {@code join_request.updated} on each {@code user:{id}} in {@code to}: the room's active admins (a new request, a
 * withdrawal, or the decision another admin made) and, for a decision, the requester.
 * status: pending (new), approved, declined, or withdrawn (the request is gone).
 */
public record JoinRequestChanged(Set<UUID> to, Payload payload) {

    public record Payload(UUID requestId, UUID conversationId, UUID userId, String status) {}
}
