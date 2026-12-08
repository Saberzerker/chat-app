package com.chatapp.chat;

import com.chatapp.profile.PublicProfile;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** JSON shapes of the chat API (snake_case on the wire). */
final class Api {

    private Api() {}

    record Member(UUID id, String username, String displayName, String avatarPath, String role) {}

    record Conversation(UUID id, String type, Instant createdAt, List<Member> members) {}

    /** One row of the chat list. lastMessage is null in a chat with nothing visible yet. */
    record ListItem(UUID id, String type, Instant createdAt, PublicProfile otherUser, Message lastMessage, long unreadCount) {}

    record Page(List<Message> messages, boolean hasMore) {}

    record Started(Conversation conversation, boolean created) {}

    record Sent(Message message, boolean created) {}
}
