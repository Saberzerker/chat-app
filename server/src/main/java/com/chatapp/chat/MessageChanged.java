package com.chatapp.chat;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * Published once, after an edit or an erase is committed (never when nothing changed). RealtimeAnnouncer sends each of
 * memberIds {@code message.updated} or, when deleted, {@code message.deleted}. memberIds is everyone who may see that
 * message, including people who left after it (empty over {@link GroupService#FANOUT_MAX}: they fetch /changes).
 * A deleted event has no content.
 */
public record MessageChanged(UUID conversationId, UUID messageId, long seq, boolean deleted, String content, Instant editedAt,
        Instant deletedAt, long changeSeq, List<UUID> memberIds) {}
