package com.chatapp.chat;

import java.util.List;
import java.util.UUID;

/**
 * Published once, after a new message is committed (never for a retried client_id). RealtimeAnnouncer (S2-4) listens for
 * this and announces to each of memberIds (members who have not left). It runs on the sender's request thread, and a
 * listener that throws is logged and ignored, so the message stays saved.
 */
public record MessageCreated(Message message, List<UUID> memberIds) {}
