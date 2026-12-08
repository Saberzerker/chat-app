package com.chatapp.chat;

import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/**
 * Typing is relayed by the server, not sent by browsers: Realtime lets a sender put any user_id in a broadcast, so the
 * only way a receiver can trust "who" is that the server read it from the login token. Nothing is stored.
 */
@Service
class TypingService {

    /** The website sends at most one every 2 seconds; this only stops a client that ignores that. */
    static final long MIN_GAP_MS = 1000;
    /**
     * Every relay is one event per listener, and the free plan allows 100 events a second for the whole project, so a
     * 256-member group with a few typers would get everyone disconnected. Bigger chats get no typing indicator.
     */
    static final int MAX_MEMBERS = 50;
    private static final int PRUNE_ABOVE = 10_000;

    private record Last(long at, boolean typing) {}

    // shortcut: per-server memory, so two servers would each allow one per second; fine until we run more than one.
    private final Map<String, Last> last = new ConcurrentHashMap<>();
    private final JdbcClient db;
    private final ApplicationEventPublisher events;

    TypingService(JdbcClient db, ApplicationEventPublisher events) {
        this.db = db;
        this.events = events;
    }

    /** 404 if the caller never belonged, 403 once they left. A repeat of the same state within MIN_GAP_MS is dropped. */
    void typing(UUID me, UUID chat, boolean typing) {
        // A plain read, no lock: typing must never queue behind message sends. A leave committed a moment ago is at worst one stray event.
        var left = db.sql("select left_at_seq is not null from public.conversation_members where conversation_id = :c and user_id = :u")
                .param("c", chat).param("u", me).query(Boolean.class).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (left) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You left this chat");
        }
        int active = db.sql("select count(*) from (select 1 from public.conversation_members where conversation_id = :c and left_at_seq is null limit :n) x")
                .param("c", chat).param("n", MAX_MEMBERS + 1).query(Integer.class).single();
        if (active > MAX_MEMBERS) {
            return;
        }
        long now = System.currentTimeMillis();
        if (last.size() > PRUNE_ABOVE) {
            last.values().removeIf(l -> now - l.at() > 10 * MIN_GAP_MS);
        }
        boolean[] send = {false};
        last.compute(chat + ":" + me, (k, old) -> {
            send[0] = old == null || old.typing() != typing || now - old.at() >= MIN_GAP_MS;
            return send[0] ? new Last(now, typing) : old;
        });
        if (send[0]) {
            try {
                events.publishEvent(new TypingChanged(chat, me, typing));
            } catch (RuntimeException e) {
                // Typing is a hint: never an error for the person typing.
            }
        }
    }
}
