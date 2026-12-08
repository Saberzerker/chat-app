package com.chatapp.outbox;

import java.time.Instant;
import java.util.UUID;
import tools.jackson.databind.json.JsonMapper;

/** One outbox_events row. Ids and kinds only: no text and no names. messageId, userId and kind are null where they do not apply. */
public record OutboxEvent(long id, String type, UUID conversationId, UUID messageId, UUID userId, String kind, Instant createdAt) {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    /** The Kafka value, e.g. {"id":42,"type":"message.created","conversation_id":"..","message_id":"..","user_id":"..","kind":"text","created_at":".."}. A consumer dedupes on id. */
    public String toJson() {
        var m = new java.util.LinkedHashMap<String, Object>();
        m.put("id", id);
        m.put("type", type);
        m.put("conversation_id", conversationId);
        if (messageId != null) {
            m.put("message_id", messageId);
        }
        if (userId != null) {
            m.put("user_id", userId);
        }
        if (kind != null) {
            m.put("kind", kind);
        }
        m.put("created_at", createdAt.toString());
        return JSON.writeValueAsString(m);
    }
}
