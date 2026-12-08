package com.chatapp.chat;

import com.chatapp.chat.Api.Page;
import com.chatapp.chat.Api.Sent;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

@Service
class MessageService {

    static final int PAGE_SIZE = 50;
    /** Counted in characters (an emoji is one). */
    static final int MAX_TEXT = 4000;
    private static final Logger log = LoggerFactory.getLogger(MessageService.class);
    private static final String COLUMNS = "id, conversation_id, sender_id, seq, client_id, kind, content, created_at";

    private final JdbcClient db;
    private final Members members;
    private final TransactionTemplate tx;
    private final ApplicationEventPublisher events;

    MessageService(JdbcClient db, Members members, TransactionTemplate tx, ApplicationEventPublisher events) {
        this.db = db;
        this.members = members;
        this.tx = tx;
        this.events = events;
    }

    /**
     * Saves a text message. In one transaction: lock the chat row (so senders in this chat go one at a time), return the
     * original if this client_id was already saved, else take the next seq and insert. A rolled-back transaction gives its
     * seq back, so numbers have no gaps.
     */
    Sent send(UUID me, UUID conversationId, UUID clientId, String content) {
        Sent sent;
        try {
            sent = tx.execute(status -> saveInTransaction(me, conversationId, clientId, content));
        } catch (DuplicateKeyException e) {
            // Two sends of one client_id into different chats raced; the loser's seq was rolled back.
            throw clientIdUsedElsewhere();
        }
        if (sent.created()) {
            announce(sent.message());
        }
        return sent;
    }

    private Sent saveInTransaction(UUID me, UUID chat, UUID clientId, String content) {
        Optional<Boolean> left = db.sql("""
                select m.left_at_seq is not null from public.conversations c
                join public.conversation_members m on m.conversation_id = c.id
                where c.id = :c and m.user_id = :u for update of c""")
                .param("c", chat).param("u", me).query(Boolean.class).optional();
        if (left.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        if (left.get()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You left this chat");
        }
        Optional<Message> existing = db.sql("select " + COLUMNS + " from public.messages where sender_id = :u and client_id = :id")
                .param("u", me).param("id", clientId).query(MessageService::message).optional();
        if (existing.isPresent()) {
            if (existing.get().conversationId().equals(chat)) {
                return new Sent(existing.get(), false);
            }
            throw clientIdUsedElsewhere();
        }
        long seq = db.sql("update public.conversations set last_seq = last_seq + 1, last_message_at = clock_timestamp() where id = :c returning last_seq")
                .param("c", chat).query(Long.class).single();
        Message saved = db.sql("""
                insert into public.messages (conversation_id, sender_id, seq, client_id, kind, content, created_at)
                values (:c, :u, :seq, :id, 'text', :content, clock_timestamp()) returning """ + " " + COLUMNS)
                .param("c", chat).param("u", me).param("seq", seq).param("id", clientId).param("content", content)
                .query(MessageService::message).single();
        return new Sent(saved, true);
    }

    /** Tells the RealtimeAnnouncer. Only members still in the chat: someone who left gets nothing. A failing listener must not turn a saved message into an error. */
    private void announce(Message m) {
        try {
            List<UUID> ids = db.sql("select user_id from public.conversation_members where conversation_id = :c and left_at_seq is null")
                    .param("c", m.conversationId()).query(UUID.class).list();
            events.publishEvent(new MessageCreated(m, ids));
        } catch (RuntimeException e) {
            log.warn("Message {} is saved, but announcing it failed", m.id(), e);
        }
    }

    /**
     * 50 messages in seq order (oldest first). With after: the next ones past that seq. Otherwise the ones before
     * `before` (default: the newest). hasMore says whether more exist in the direction asked for.
     */
    Page page(UUID me, UUID chat, Long before, Long after) {
        Members.Window w = members.find(chat, me).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        boolean forward = after != null;
        List<Message> rows = db.sql("select " + COLUMNS + " from public.messages where conversation_id = :c and deleted_at is null"
                        + " and seq >= :lo and seq <= :hi and "
                        + (forward ? "seq > :cursor order by seq asc" : "seq < :cursor order by seq desc") + " limit :n")
                .param("c", chat).param("lo", w.historyFromSeq()).param("hi", w.upper())
                .param("cursor", forward ? after : before == null ? Long.MAX_VALUE : before)
                .param("n", PAGE_SIZE + 1)
                .query(MessageService::message).list();
        boolean more = rows.size() > PAGE_SIZE;
        List<Message> page = new ArrayList<>(rows.subList(0, Math.min(rows.size(), PAGE_SIZE)));
        if (!forward) {
            Collections.reverse(page);
        }
        return new Page(page, more);
    }

    private static Message message(ResultSet rs, int i) throws SQLException {
        return new Message(rs.getObject("id", UUID.class), rs.getObject("conversation_id", UUID.class),
                rs.getObject("sender_id", UUID.class), rs.getLong("seq"), rs.getObject("client_id", UUID.class),
                rs.getString("kind"), rs.getString("content"), ConversationService.instant(rs, "created_at"));
    }

    /** Says nothing about the other chat. */
    private static ResponseStatusException clientIdUsedElsewhere() {
        return new ResponseStatusException(HttpStatus.CONFLICT, "client_id already used");
    }
}
