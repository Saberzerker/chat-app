package com.chatapp.realtime;

import static org.assertj.core.api.Assertions.assertThat;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.chatapp.chat.Message;
import com.chatapp.chat.MessageChanged;
import com.chatapp.chat.MessageCreated;
import com.chatapp.config.AppProperties;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.PropertyNamingStrategies;
import tools.jackson.databind.json.JsonMapper;

/** The announcer against a stand-in Realtime: what it sends, and that a slow or dead Realtime never holds up a send. */
class RealtimeAnnouncerTests {

    static final String SECRET = "sb_secret_unit_test_value";
    static final JsonMapper JSON = JsonMapper.builder().propertyNamingStrategy(PropertyNamingStrategies.SNAKE_CASE).build();

    record Hit(String path, String apikey, String authorization, String contentType, String body) {}

    final List<Hit> hits = new CopyOnWriteArrayList<>();
    final AtomicInteger reached = new AtomicInteger();
    volatile CountDownLatch hold = new CountDownLatch(0);
    volatile int status = 202;
    volatile String replyBody = "";
    HttpServer server;
    RealtimeAnnouncer announcer;

    @AfterEach
    void stop() {
        hold.countDown();
        if (announcer != null) announcer.close();
        if (server != null) server.stop(0);
    }

    /** Starts the stand-in; every request waits for `hold` first. */
    String start() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.setExecutor(Executors.newCachedThreadPool());
        server.createContext("/", ex -> {
            reached.incrementAndGet();
            String body = new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            hits.add(new Hit(ex.getRequestURI().getPath(), ex.getRequestHeaders().getFirst("apikey"),
                    ex.getRequestHeaders().getFirst("Authorization"), ex.getRequestHeaders().getFirst("Content-Type"), body));
            try {
                hold.await();
            } catch (InterruptedException ignored) {
                Thread.currentThread().interrupt();
            }
            byte[] out = replyBody.getBytes(StandardCharsets.UTF_8);
            ex.sendResponseHeaders(status, out.length == 0 ? -1 : out.length);
            if (out.length > 0) ex.getResponseBody().write(out);
            ex.close();
        });
        server.start();
        return "http://127.0.0.1:" + server.getAddress().getPort();
    }

    RealtimeAnnouncer announcerFor(String url, int timeoutSeconds) {
        AppProperties p = new AppProperties(url, "", List.of("http://localhost"), "http://localhost:5173", "sb_publishable_x", SECRET, "demo.invalid", timeoutSeconds);
        return announcer = new RealtimeAnnouncer(p, JSON);
    }

    /** Waits for a thing that happens in the background, up to 5 seconds. */
    static void until(java.util.function.BooleanSupplier ok) throws InterruptedException {
        for (int i = 0; i < 250 && !ok.getAsBoolean(); i++) {
            Thread.sleep(20);
        }
        assertThat(ok.getAsBoolean()).isTrue();
    }

    static MessageCreated created(UUID... members) {
        Message m = new Message(UUID.randomUUID(), UUID.randomUUID(), members[0], 7, UUID.randomUUID(), "text", "hello \"you\"", Instant.parse("2026-12-08T10:00:00Z"));
        return new MessageCreated(m, List.of(members));
    }

    @Test
    void sendsOneBatchWithOnePrivateEntryPerMemberAndTheSecretKeyOnly() throws Exception {
        announcerFor(start(), 3);
        UUID a = UUID.randomUUID(), b = UUID.randomUUID();
        MessageCreated e = created(a, b);
        announcer.on(e);
        until(() -> hits.size() == 1);
        Hit h = hits.get(0);
        assertThat(h.path()).isEqualTo("/realtime/v1/api/broadcast");
        assertThat(h.apikey()).isEqualTo(SECRET);
        assertThat(h.authorization()).isNull();
        assertThat(h.contentType()).startsWith("application/json");
        JsonNode msgs = JSON.readTree(h.body()).get("messages");
        assertThat(msgs).hasSize(2);
        assertThat(List.of(msgs.get(0).get("topic").asString(), msgs.get(1).get("topic").asString()))
                .containsExactlyInAnyOrder("user:" + a, "user:" + b);
        for (JsonNode m : msgs) {
            assertThat(m.get("event").asString()).isEqualTo("message.created");
            assertThat(m.get("private").asBoolean()).isTrue();
            JsonNode p = m.get("payload");
            assertThat(p.get("id").asString()).isEqualTo(e.message().id().toString());
            assertThat(p.get("conversation_id").asString()).isEqualTo(e.message().conversationId().toString());
            assertThat(p.get("sender_id").asString()).isEqualTo(a.toString());
            assertThat(p.get("seq").asLong()).isEqualTo(7);
            assertThat(p.get("client_id").asString()).isEqualTo(e.message().clientId().toString());
            assertThat(p.get("kind").asString()).isEqualTo("text");
            assertThat(p.get("content").asString()).isEqualTo("hello \"you\"");
            assertThat(p.get("created_at").asString()).isEqualTo("2026-12-08T10:00:00Z");
        }
    }

    @Test
    void anEditIsAnnouncedWithTheNewTextAndADeleteWithIdsOnly() throws Exception {
        announcerFor(start(), 3);
        UUID a = UUID.randomUUID(), chat = UUID.randomUUID(), msg = UUID.randomUUID();
        Instant at = Instant.parse("2026-12-08T10:05:00Z");
        announcer.on(new MessageChanged(chat, msg, 7, false, "new text", at, null, 4, List.of(a)));
        announcer.on(new MessageChanged(chat, msg, 7, true, null, null, at, 5, List.of(a)));
        until(() -> hits.size() == 2);
        JsonNode updated = null, deleted = null;
        for (Hit h : hits) {
            JsonNode m = JSON.readTree(h.body()).get("messages").get(0);
            if (m.get("event").asString().equals("message.updated")) updated = m; else deleted = m;
        }
        assertThat(updated.get("topic").asString()).isEqualTo("user:" + a);
        assertThat(updated.get("payload").get("content").asString()).isEqualTo("new text");
        assertThat(updated.get("payload").get("edited_at").asString()).isEqualTo("2026-12-08T10:05:00Z");
        assertThat(updated.get("payload").get("change_seq").asLong()).isEqualTo(4);
        JsonNode p = deleted.get("payload");
        assertThat(deleted.get("event").asString()).isEqualTo("message.deleted");
        assertThat(p.get("id").asString()).isEqualTo(msg.toString());
        assertThat(p.has("content")).isFalse();
        assertThat(p.get("deleted_at").asString()).isEqualTo("2026-12-08T10:05:00Z");
        assertThat(p.get("change_seq").asLong()).isEqualTo(5);
    }

    @Test
    void aSlowRealtimeNeverDelaysTheCaller() throws Exception {
        hold = new CountDownLatch(1); // the stand-in never answers
        announcerFor(start(), 1);
        long t0 = System.nanoTime();
        announcer.on(created(UUID.randomUUID(), UUID.randomUUID()));
        assertThat(Duration.ofNanos(System.nanoTime() - t0)).isLessThan(Duration.ofMillis(250));
    }

    @Test
    void aDeadRealtimeNeverFailsOrDelaysTheCaller() throws Exception {
        String url = start();
        server.stop(0);
        server = null;
        announcerFor(url, 1);
        long t0 = System.nanoTime();
        for (int i = 0; i < 20; i++) {
            announcer.on(created(UUID.randomUUID()));
        }
        assertThat(Duration.ofNanos(System.nanoTime() - t0)).isLessThan(Duration.ofMillis(500));
    }

    @Test
    void aFloodWhileRealtimeIsStuckIsDroppedNotQueuedWithoutLimit() throws Exception {
        hold = new CountDownLatch(1);
        announcerFor(start(), 1);
        long t0 = System.nanoTime();
        for (int i = 0; i < 5000; i++) {
            announcer.on(created(UUID.randomUUID()));
        }
        assertThat(Duration.ofNanos(System.nanoTime() - t0)).isLessThan(Duration.ofSeconds(2));
        assertThat(announcer.waiting()).isLessThanOrEqualTo(RealtimeAnnouncer.QUEUE);
        assertThat(announcer.dropped()).isGreaterThan(5000 - RealtimeAnnouncer.QUEUE - RealtimeAnnouncer.THREADS - 1);
    }

    @Test
    void anErrorAnswerIsLoggedWithoutTheKeyOrTheMessageText() throws Exception {
        status = 401;
        replyBody = "{\"echo\":\"" + SECRET + " hello\"}";
        announcerFor(start(), 3);
        Logger log = (Logger) LoggerFactory.getLogger(RealtimeAnnouncer.class);
        ListAppender<ILoggingEvent> logs = new ListAppender<>();
        logs.start();
        log.addAppender(logs);
        try {
            announcer.on(created(UUID.randomUUID()));
            until(() -> logs.list.stream().anyMatch(l -> l.getLevel().isGreaterOrEqual(ch.qos.logback.classic.Level.WARN)));
            String all = logs.list.stream().map(l -> l.getFormattedMessage() + " " + l.getThrowableProxy()).reduce("", String::concat);
            assertThat(all).contains("401").doesNotContain(SECRET).doesNotContain("hello");
        } finally {
            log.detachAppender(logs);
        }
    }

    @Test
    void nobodyToTellMeansNoCall() throws Exception {
        announcerFor(start(), 1);
        announcer.on(new MessageCreated(created(UUID.randomUUID()).message(), List.of()));
        Thread.sleep(300); // nothing may arrive, so a short wait is the only proof
        assertThat(reached.get()).isZero();
    }

    @Test
    void typingGoesOnTheChatChannelAsOnePrivateEntryWithTheTypersId() throws Exception {
        announcerFor(start(), 3);
        UUID chat = UUID.randomUUID(), who = UUID.randomUUID();
        announcer.on(new com.chatapp.chat.TypingChanged(chat, who, true));
        until(() -> hits.size() == 1);
        JsonNode msgs = JSON.readTree(hits.get(0).body()).get("messages");
        assertThat(msgs).hasSize(1);
        JsonNode m = msgs.get(0);
        assertThat(m.get("topic").asString()).isEqualTo("chat:" + chat);
        assertThat(m.get("event").asString()).isEqualTo("typing");
        assertThat(m.get("private").asBoolean()).isTrue();
        assertThat(m.get("payload").get("user_id").asString()).isEqualTo(who.toString());
        assertThat(m.get("payload").get("conversation_id").asString()).isEqualTo(chat.toString());
        assertThat(m.get("payload").get("is_typing").asBoolean()).isTrue();
    }

    @Test
    void aFolderOrArchiveChangeGoesToThatPersonsOwnChannelOnly() throws Exception {
        announcerFor(start(), 3);
        UUID me = UUID.randomUUID(), chat = UUID.randomUUID();
        announcer.on(new com.chatapp.folder.Organized(me, "archive.updated", java.util.Map.of("conversation_id", chat)));
        until(() -> hits.size() == 1);
        JsonNode msgs = JSON.readTree(hits.get(0).body()).get("messages");
        assertThat(msgs).hasSize(1);
        assertThat(msgs.get(0).get("topic").asString()).isEqualTo("user:" + me);
        assertThat(msgs.get(0).get("event").asString()).isEqualTo("archive.updated");
        assertThat(msgs.get(0).get("private").asBoolean()).isTrue();
        assertThat(msgs.get(0).get("payload").get("conversation_id").asString()).isEqualTo(chat.toString());
    }
}
