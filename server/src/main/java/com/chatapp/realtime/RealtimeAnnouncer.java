package com.chatapp.realtime;

import com.chatapp.chat.MessageCreated;
import com.chatapp.config.AppProperties;
import jakarta.annotation.PreDestroy;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Map;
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
        try {
            if (e.memberIds().isEmpty()) {
                return;
            }
            List<Map<String, Object>> entries = e.memberIds().stream()
                    .<Map<String, Object>>map(id -> Map.of("topic", "user:" + id, "event", EVENT, "payload", e.message(), "private", true))
                    .toList();
            String body = json.writeValueAsString(Map.of("messages", entries));
            pool.execute(() -> send(body));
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
