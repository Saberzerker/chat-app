package com.chatapp.realtime;

import com.chatapp.chat.ChatChanged;
import com.chatapp.chat.JoinRequestChanged;
import com.chatapp.chat.MessageChanged;
import com.chatapp.chat.MessageCreated;
import com.chatapp.chat.ReceiptsChanged;
import com.chatapp.chat.RepoActivityChanged;
import com.chatapp.chat.TypingChanged;
import com.chatapp.config.AppProperties;
import com.chatapp.folder.Organized;
import jakarta.annotation.PreDestroy;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

/**
 * Tells each member's devices about a new message, over Supabase Realtime's HTTP broadcast endpoint. The message is
 * already saved and committed, and clients catch up with {@code ?after=}, so a lost announcement is fine: this never
 * blocks, never throws, and drops the overflow instead of queueing without limit.
 *
 * <p>Why HTTP and not {@code realtime.send()} in SQL: that stores a copy of the text in {@code realtime.messages}
 * for 3 days, which would outlive a deleted message. The HTTP call keeps nothing. It needs the secret key (the only
 * caller that may send on a private channel; browsers never can), sent on this one call only and never logged.
 */
@Component
public class RealtimeAnnouncer {

    static final int THREADS = 2;
    /** Announcements waiting for a free thread; the rest are dropped. At most about 16 KB each. */
    static final int QUEUE = 200;
    public static final String EVENT = "message.created";
    public static final String UPDATED_EVENT = "message.updated";
    public static final String DELETED_EVENT = "message.deleted";
    public static final String TYPING_EVENT = "typing";
    public static final String CHAT_EVENT = "chat.updated";
    public static final String JOIN_EVENT = "join_request.updated";
    public static final String ACTIVITY_EVENT = "repo_activity";
    public static final String RECEIPT_EVENT = "receipt.updated";
    public static final String MEMBER_RECEIPT_EVENT = "receipt.member_updated";
    /** Entries per broadcast call. */
    static final int BATCH = 100;
    private static final Logger log = LoggerFactory.getLogger(RealtimeAnnouncer.class);

    private final HttpClient http;
    private final Duration timeout;
    private final URI endpoint;
    private final String secretKey;
    private final JsonMapper json;
    private final ThreadPoolExecutor pool = new ThreadPoolExecutor(THREADS, THREADS, 0, TimeUnit.SECONDS,
            new ArrayBlockingQueue<>(QUEUE), r -> {
                Thread t = new Thread(r, "realtime-announce");
                t.setDaemon(true);
                return t;
            });
    private final AtomicLong dropped = new AtomicLong();
    private final AtomicLong lastDropLog = new AtomicLong();

    RealtimeAnnouncer(AppProperties props, JsonMapper json) {
        this.timeout = Duration.ofSeconds(props.supabaseTimeoutSeconds());
        this.http = HttpClient.newBuilder().connectTimeout(timeout).build();
        this.endpoint = URI.create(props.supabaseUrl().replaceAll("/+$", "") + "/realtime/v1/api/broadcast");
        this.secretKey = props.supabaseSecretKey();
        this.json = json;
    }

    /** Runs on the sender's request thread, after the commit: only builds the body and hands it over. */
    @EventListener
    void on(MessageCreated e) {
        queue(e.memberIds().stream().map(id -> entry(id, EVENT, e.message())).toList());
    }

    /** An edit or an erase. The erase payload is ids and times only; the old text is never sent again. */
    @EventListener
    void on(MessageChanged e) {
        Map<String, Object> payload = new java.util.LinkedHashMap<>();
        payload.put("id", e.messageId());
        payload.put("conversation_id", e.conversationId());
        payload.put("seq", e.seq());
        if (e.deleted()) {
            payload.put("deleted_at", e.deletedAt());
        } else {
            payload.put("content", e.content());
            payload.put("edited_at", e.editedAt());
        }
        payload.put("change_seq", e.changeSeq());
        queue(e.memberIds().stream().map(id -> entry(id, e.deleted() ? DELETED_EVENT : UPDATED_EVENT, payload)).toList());
    }

    /** A group changed: each person gets their own entry as {@code chat.updated} (a removed person's carries left_at_seq). */
    @EventListener
    void on(ChatChanged e) {
        queue(e.updates().entrySet().stream().map(u -> entry(u.getKey(), CHAT_EVENT, u.getValue())).toList());
    }

    /** A join request changed: the people listed in `to` each get the same small payload (ids and status, no text). */
    @EventListener
    void on(JoinRequestChanged e) {
        queue(e.to().stream().map(id -> entry(id, JOIN_EVENT, e.payload())).toList());
    }

    /** New repo activity: the members listed (nobody in a big room) each get the same payload of at most 10 rows. */
    @EventListener
    void on(RepoActivityChanged e) {
        queue(e.to().stream().map(id -> entry(id, ACTIVITY_EVENT, e.payload())).toList());
    }

    /**
     * The person's own devices get {@code receipt.updated} (their cursors and unread count); each person in tickRecipients gets
     * {@code receipt.member_updated} (this person's cursors: the client updates the ticks of its own messages from them).
     */
    @EventListener
    void on(ReceiptsChanged e) {
        List<Map<String, Object>> entries = new java.util.ArrayList<>();
        entries.add(entry(e.userId(), RECEIPT_EVENT, Map.of("conversation_id", e.conversationId(), "delivered_seq", e.deliveredSeq(),
                "read_seq", e.readSeq(), "unread_count", e.unreadCount())));
        Map<String, Object> tick = Map.of("conversation_id", e.conversationId(), "user_id", e.userId(),
                "delivered_seq", e.deliveredSeq(), "read_seq", e.readSeq());
        e.tickRecipients().forEach(id -> entries.add(entry(id, MEMBER_RECEIPT_EVENT, tick)));
        queue(entries);
    }

    /** One entry on the chat's own channel: everyone who has the chat open (and may listen there) hears it, whoever typed included. */
    @EventListener
    void on(TypingChanged e) {
        queue(List.of(Map.of("topic", "chat:" + e.conversationId(), "event", TYPING_EVENT, "private", true,
                "payload", Map.of("conversation_id", e.conversationId(), "user_id", e.userId(), "is_typing", e.typing()))));
    }

    /** A folder or archive change goes to that person's own devices only. */
    @EventListener
    void on(Organized e) {
        queue(List.of(entry(e.userId(), e.event(), e.payload())));
    }

    private static Map<String, Object> entry(UUID user, String event, Object payload) {
        return Map.of("topic", "user:" + user, "event", event, "payload", payload, "private", true);
    }

    /** One call per BATCH entries, so a call stays small whatever the group size. */
    private void queue(List<Map<String, Object>> entries) {
        try {
            for (int from = 0; from < entries.size(); from += BATCH) {
                String body = json.writeValueAsString(Map.of("messages", entries.subList(from, Math.min(entries.size(), from + BATCH))));
                pool.execute(() -> send(body));
            }
        } catch (RejectedExecutionException full) {
            long n = dropped.incrementAndGet(), now = System.nanoTime(), last = lastDropLog.get();
            // One line per 30 seconds, so a flood cannot flood the log too.
            if ((n == 1 || now - last > 30_000_000_000L) && lastDropLog.compareAndSet(last, now)) {
                log.warn("Realtime is too slow: dropping announcements (clients catch up with ?after=); {} dropped so far", n);
            }
        } catch (RuntimeException ex) {
            log.warn("Could not prepare a Realtime announcement: {}", ex.getClass().getSimpleName());
        }
    }

    /** Logs the answer's status only: never the key, the text, or the answer's body. */
    private void send(String body) {
        try {
            HttpRequest req = HttpRequest.newBuilder(endpoint).timeout(timeout)
                    .header("apikey", secretKey).header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(body)).build();
            int status = http.send(req, HttpResponse.BodyHandlers.discarding()).statusCode();
            if (status != 202 && status != 200) {
                log.warn("Realtime refused an announcement with status {}", status);
            }
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
        } catch (Exception ex) {
            log.warn("Realtime did not take an announcement: {}", ex.getClass().getSimpleName());
        }
    }

    int waiting() {
        return pool.getQueue().size();
    }

    long dropped() {
        return dropped.get();
    }

    @PreDestroy
    public void close() {
        pool.shutdownNow();
    }
}
