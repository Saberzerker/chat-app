package com.chatapp.chat;

import java.util.List;
import java.util.UUID;

/**
 * Published once, after a receipt change is committed (never for a request that changed nothing). RealtimeAnnouncer sends
 * the person's own devices {@code receipt.updated} (with their unread count), and each of tickRecipients
 * {@code receipt.member_updated}: the people with a message this change moved, so a ticks update reaches only those who
 * show ticks for it. tickRecipients is empty when more than {@link GroupService#FANOUT_MAX} people would be told: they fetch.
 */
public record ReceiptsChanged(UUID conversationId, UUID userId, long deliveredSeq, long readSeq, long unreadCount, List<UUID> tickRecipients) {}
