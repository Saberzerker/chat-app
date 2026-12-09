package com.chatapp.chat;

import com.chatapp.profile.PublicProfile;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** JSON shapes of the chat API (snake_case on the wire). */
final class Api {

    private Api() {}

    /** The cursors and joined_at let a client work out ticks (see Receipts.status); null for someone listed from a leaver's snapshot. */
    record Member(UUID id, String username, String displayName, String avatarPath, String githubUsername, String role,
            Long deliveredSeq, Long readSeq, Instant joinedAt) {}

    /** What PUT /receipts answers: the caller's cursors as stored now. */
    record Cursors(long deliveredSeq, long readSeq) {}

    /**
     * name and history_open are null in a 1-1 (history_open too for someone who left); left_at_seq is null while you are in.
     * repo is set for repo rooms only. description and has_photo are empty for someone who left (like history_open).
     * muted: pushes from this chat are off for the caller; muted_until is the end time, null when muted until unmuted (or not muted).
     */
    record Conversation(UUID id, String type, Instant createdAt, List<Member> members, String name, Boolean historyOpen, Long leftAtSeq,
            Repo repo, String description, boolean hasPhoto, boolean muted, Instant mutedUntil) {}

    /** The GitHub repo a repo room is about; the Conversation's repo is null for every other chat. */
    record Repo(String owner, String name, boolean ownerVerified) {}

    /**
     * One row of the chat list. lastMessage is null in a chat with nothing visible yet; otherUser is null in a group.
     * archivedAt: when the caller archived it (null if not); folderIds: the caller's own folders holding it, in folder order.
     */
    record ListItem(UUID id, String type, Instant createdAt, PublicProfile otherUser, Message lastMessage, long unreadCount,
            String name, Long leftAtSeq, Instant archivedAt, List<UUID> folderIds,
            boolean hasPhoto, boolean muted, Instant mutedUntil) {}

    /** hasMoreAfter: only for ?around= (newer messages exist past this page); null otherwise, where hasMore says more exist in the direction asked for. */
    /** changeSeq: the chat's change counter as it was before these messages were read; keep it and ask GET /changes?since= on reconnect. */
    record Page(List<Message> messages, boolean hasMore, long changeSeq,
            @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) Boolean hasMoreAfter) {}

    /** What POST /conversations/{id}/search answers: hits newest first (the same message JSON as the feed), total_count capped at 1000. */
    record SearchResult(List<Message> results, int totalCount, boolean hasMore) {}

    /** What GET /changes answers: edited or erased messages (one entry each, as they are now), and the counter to ask from next time. */
    record Changes(List<Message> messages, boolean hasMore, long changeSeq) {}

    record Started(Conversation conversation, boolean created) {}

    /** memberIds: who is told about a new message, read in the transaction that saved it (empty for a retry). */
    record Sent(Message message, boolean created, List<UUID> memberIds) {}

    /**
     * What anyone logged in may learn about a repo room: its repo and their own standing, nothing from the chat.
     * requestStatus is none, pending or declined (declined only while the wait to ask again lasts); requestId only
     * when pending; canAskAgainAt only when declined.
     */
    @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
    record Preview(UUID id, String type, Repo repo, boolean isMember, String requestStatus, UUID requestId, Instant canAskAgainAt) {}

    /** status: pending, approved or declined (the list only ever shows pending). decidedAt is null while pending. */
    record JoinRequest(UUID id, UUID conversationId, PublicProfile user, String status, Instant createdAt, Instant decidedAt) {}

    record JoinRequests(List<JoinRequest> items) {}

    record Asked(JoinRequest request, boolean created) {}

    /** What POST /messages/{id}/forward answers: the copies, in the order of the destinations. */
    record Forwarded(List<Message> messages) {}
}
