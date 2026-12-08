package com.chatapp.chat;

import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/**
 * Published once, after new repo activity is committed. RealtimeAnnouncer sends the payload as event {@code repo_activity}
 * on each {@code user:{id}} in {@code to}: the room's members, or nobody when the room has over FANOUT_MAX members
 * (they fetch GET /activity instead). items holds at most 10 of the new rows, newest last; more says there were more.
 */
public record RepoActivityChanged(Set<UUID> to, Payload payload) {

    /** One activity row, as the Activity tab shows it. All text came from GitHub: show it as text. */
    public record Item(long id, String kind, String action, String title, String url, String actor, Instant happenedAt) {}

    public record Payload(UUID conversationId, List<Item> items, boolean more) {}
}
