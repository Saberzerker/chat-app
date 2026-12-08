package com.chatapp.chat;

import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/** The one place that answers "is this user in this chat, and which messages may they see". */
@Component
class Members {

    /** Visible messages have seq between historyFromSeq and leftAtSeq (no upper end while null). */
    record Window(long historyFromSeq, Long leftAtSeq) {
        long upper() {
            return leftAtSeq == null ? Long.MAX_VALUE : leftAtSeq;
        }
    }

    private final JdbcClient db;

    Members(JdbcClient db) {
        this.db = db;
    }

    Optional<Window> find(UUID conversationId, UUID userId) {
        return db.sql("select history_from_seq, left_at_seq from public.conversation_members where conversation_id = :c and user_id = :u")
                .param("c", conversationId).param("u", userId)
                .query((rs, i) -> new Window(rs.getLong("history_from_seq"), rs.getObject("left_at_seq", Long.class)))
                .optional();
    }
}
