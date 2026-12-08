package com.chatapp.chat;

import java.util.Map;
import java.util.UUID;

/**
 * Published once, after a group change is committed. RealtimeAnnouncer sends each user their own entry as event
 * {@code chat.updated} on {@code user:{id}}. A person who was removed gets one entry (leftAtSeq set) and nothing later.
 * In a group over {@link GroupService#FANOUT_MAX} members only the people directly affected are listed; the rest fetch.
 */
public record ChatChanged(Map<UUID, Update> updates) {

    /** historyOpen is null for someone who left: the setting is newer than what they may see. */
    public record Update(UUID conversationId, String type, String reason, String name, Boolean historyOpen, Long leftAtSeq) {}
}
