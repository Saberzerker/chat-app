package com.chatapp.chat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.outbox.OutboxEvent;
import com.chatapp.push.PushSender;
import com.chatapp.push.PushService;
import com.chatapp.support.LocalSupabase;
import com.chatapp.support.SupabaseTestUsers.User;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.test.context.TestPropertySource;

/**
 * S4-7: pushes go only to offline people who allowed them, grouped, without message text; every failure in A5 is handled.
 * A fake stands in for Firebase, and the outbox rows (what Kafka would carry) are handed to PushService directly.
 */
@Import(PushTests.Fake.class)
@TestPropertySource(properties = {"app.push.poll-ms=3600000", "app.outbox.poll-ms=3600000", "app.push.group-seconds=300", "app.push.max-age-seconds=3600"})
class PushTests extends ChatTestBase {

    record Sent(String token, PushSender.Push push) {}

    static class FakeSender implements PushSender {
        volatile boolean enabled = true;
        /** Token -> what to answer; default SENT. */
        final java.util.concurrent.ConcurrentHashMap<String, Result> answers = new java.util.concurrent.ConcurrentHashMap<>();
        volatile Result all = null;
        final List<Sent> sent = new CopyOnWriteArrayList<>();

        public boolean enabled() {
            return enabled;
        }

        public Result send(String token, Push push) {
            Result r = all != null ? all : answers.getOrDefault(token, Result.SENT);
            if (r == Result.SENT) {
                sent.add(new Sent(token, push));
            }
            return r;
        }
    }

    @TestConfiguration
    static class Fake {
        @Bean
        @Primary
        FakeSender fakePush() {
            return new FakeSender();
        }
    }

    @Autowired
    FakeSender fcm;
    @Autowired
    PushService push;
    @Autowired
    org.springframework.jdbc.core.simple.JdbcClient db;

    long lastHandled = 0;

    @BeforeEach
    void reset() {
        fcm.enabled = true;
        fcm.all = null;
        fcm.answers.clear();
        fcm.sent.clear();
        lastHandled = LocalSupabase.count("select coalesce(max(id), 0) from public.outbox_events");
    }

    /** Feeds every outbox row written since the last call to PushService, as the Kafka consumer would. */
    void deliver() {
        List<OutboxEvent> rows = new ArrayList<>();
        db.sql("select id, event_type, conversation_id, message_id, user_id, kind, created_at from public.outbox_events where id > :i order by id")
                .param("i", lastHandled).query((rs, n) -> new OutboxEvent(rs.getLong("id"), rs.getString("event_type"), rs.getObject("conversation_id", UUID.class),
                        rs.getObject("message_id", UUID.class), rs.getObject("user_id", UUID.class), rs.getString("kind"), rs.getTimestamp("created_at").toInstant()))
                .list().forEach(rows::add);
        for (OutboxEvent e : rows) {
            push.handle(e);
            lastHandled = e.id();
        }
    }

    String device(User u, String token) throws Exception {
        String id = body(postAs(u, "/api/v1/devices", json(Map.of("fcm_token", token, "device_type", "web"))).andExpect(status().isCreated())).get("id").asString();
        // Registering counts as being seen; make the device old enough to be offline.
        LocalSupabase.exec("update public.user_devices set last_seen_at = now() - interval '1 hour' where id = ?::uuid", id);
        return id;
    }

    static String token() {
        return "tok-" + UUID.randomUUID();
    }

    void flush() {
        push.flushOnce();
    }

    @Test
    void offlineRecipientWhoAllowedGetsOnePushWithoutTheText() throws Exception {
        User a = user(), b = user();
        String t = token();
        device(b, t);
        UUID chat = startChat(a, b);
        send(a, chat, "SECRET-TEXT-123").andExpect(status().isCreated());
        deliver();
        flush();
        assertThat(fcm.sent).hasSize(1);
        Sent s = fcm.sent.get(0);
        assertThat(s.token()).isEqualTo(t);
        assertThat(s.push().title()).isNotBlank();
        assertThat(s.push().data()).containsEntry("conversation_id", chat.toString()).containsKey("message_id");
        assertThat(s.toString()).doesNotContain("SECRET-TEXT-123");
    }

    @Test
    void senderAndPeopleWithoutADeviceGetNothing() throws Exception {
        User a = user(), b = user();
        device(a, token());
        UUID chat = startChat(a, b); // b never allowed pushes
        send(a, chat, "hi").andExpect(status().isCreated());
        deliver();
        flush();
        assertThat(fcm.sent).isEmpty();
    }

    @Test
    void onlinePersonGetsNothing() throws Exception {
        User a = user(), b = user();
        String id = device(b, token());
        UUID chat = startChat(a, b);
        send(a, chat, "hi").andExpect(status().isCreated());
        deliver();
        postAs(b, "/api/v1/devices/" + id + "/seen", "{}").andExpect(status().isNoContent());
        flush();
        assertThat(fcm.sent).isEmpty();
    }

    @Test
    void doNotDisturbGetsNothing() throws Exception {
        User a = user(), b = user();
        device(b, token());
        LocalSupabase.exec("update public.profiles set dnd = true where id = ?::uuid", b.id());
        UUID chat = startChat(a, b);
        send(a, chat, "hi").andExpect(status().isCreated());
        deliver();
        flush();
        assertThat(fcm.sent).isEmpty();
    }

    @Test
    void turningNotificationsOffStopsThem() throws Exception {
        User a = user(), b = user();
        String id = device(b, token());
        UUID chat = startChat(a, b);
        deleteAs(b, "/api/v1/devices/" + id).andExpect(status().isNoContent());
        send(a, chat, "hi").andExpect(status().isCreated());
        deliver();
        flush();
        assertThat(fcm.sent).isEmpty();
    }

    @Test
    void everyDeviceGetsIt() throws Exception {
        User a = user(), b = user();
        device(b, token());
        device(b, token());
        UUID chat = startChat(a, b);
        send(a, chat, "hi").andExpect(status().isCreated());
        deliver();
        flush();
        assertThat(fcm.sent).hasSize(2);
    }

    @Test
    void manyMessagesFromOnePersonBecomeOnePushWithACount() throws Exception {
        User a = user(), b = user();
        device(b, token());
        UUID chat = startChat(a, b);
        for (int i = 0; i < 3; i++) {
            send(a, chat, "m" + i).andExpect(status().isCreated());
        }
        deliver();
        flush();
        assertThat(fcm.sent).hasSize(1);
        assertThat(fcm.sent.get(0).push().body()).contains("3");
        assertThat(fcm.sent.get(0).push().data()).containsEntry("count", "3");
    }

    @Test
    void afterAPushTheNextOnesWaitFiveMinutesThenGoOutTogether() throws Exception {
        User a = user(), b = user();
        device(b, token());
        UUID chat = startChat(a, b);
        send(a, chat, "one").andExpect(status().isCreated());
        deliver();
        flush();
        send(a, chat, "two").andExpect(status().isCreated());
        send(a, chat, "three").andExpect(status().isCreated());
        deliver();
        flush();
        assertThat(fcm.sent).hasSize(1); // the window has not passed
        LocalSupabase.exec("update public.push_state set send_after = now() - interval '1 second' where conversation_id = ?::uuid", chat);
        flush();
        assertThat(fcm.sent).hasSize(2);
        assertThat(fcm.sent.get(1).push().data()).containsEntry("count", "2");
        flush();
        assertThat(fcm.sent).hasSize(2); // nothing left to send
    }

    @Test
    void theSameEventTwiceCountsOnce() throws Exception {
        User a = user(), b = user();
        device(b, token());
        UUID chat = startChat(a, b);
        send(a, chat, "hi").andExpect(status().isCreated());
        long before = lastHandled;
        deliver();
        lastHandled = before;
        deliver(); // Kafka delivers at least once
        flush();
        assertThat(fcm.sent).hasSize(1);
        assertThat(fcm.sent.get(0).push().data()).containsEntry("count", "1");
    }

    @Test
    void aDeadTokenIsSwitchedOffAndTheOtherDeviceStillGetsIt() throws Exception {
        User a = user(), b = user();
        String dead = token(), live = token();
        String deadId = device(b, dead);
        device(b, live);
        fcm.answers.put(dead, PushSender.Result.BAD_TOKEN);
        UUID chat = startChat(a, b);
        send(a, chat, "hi").andExpect(status().isCreated());
        deliver();
        flush();
        assertThat(fcm.sent).extracting(Sent::token).containsExactly(live);
        assertThat(LocalSupabase.count("select count(*) from public.user_devices where id = ?::uuid and not is_active", deadId)).isEqualTo(1);
        // And it is not tried again.
        send(a, chat, "again").andExpect(status().isCreated());
        LocalSupabase.exec("update public.push_state set send_after = now() where conversation_id = ?::uuid", chat);
        deliver();
        LocalSupabase.exec("update public.push_state set send_after = now() where conversation_id = ?::uuid", chat);
        fcm.answers.remove(dead);
        flush();
        assertThat(fcm.sent).extracting(Sent::token).doesNotContain(dead);
    }

    @Test
    void whenFirebaseIsDownChatStillWorksAndThePushGoesOutLater() throws Exception {
        User a = user(), b = user();
        device(b, token());
        UUID chat = startChat(a, b);
        fcm.all = PushSender.Result.RETRY; // down, over its free limit, or refusing our key
        send(a, chat, "hi").andExpect(status().isCreated());
        deliver();
        flush();
        assertThat(fcm.sent).isEmpty();
        assertThat(messageCount(chat)).isEqualTo(1);
        fcm.all = null;
        flush();
        assertThat(fcm.sent).isEmpty(); // retry is backed off, not hammered
        LocalSupabase.exec("update public.push_state set send_after = now() - interval '1 second' where conversation_id = ?::uuid", chat);
        flush();
        assertThat(fcm.sent).hasSize(1);
    }

    @Test
    void aPushTooOldToMatterIsDropped() throws Exception {
        User a = user(), b = user();
        device(b, token());
        UUID chat = startChat(a, b);
        fcm.all = PushSender.Result.RETRY;
        send(a, chat, "hi").andExpect(status().isCreated());
        deliver();
        flush();
        LocalSupabase.exec("update public.push_state set first_at = now() - interval '2 hours', send_after = now() where conversation_id = ?::uuid", chat);
        fcm.all = null;
        flush();
        assertThat(fcm.sent).isEmpty();
        assertThat(LocalSupabase.count("select pending from public.push_state where conversation_id = ?::uuid", chat)).isZero();
    }

    @Test
    void withoutAFirebaseKeyNothingIsSentTheUserIsToldAndNothingBreaks() throws Exception {
        User a = user(), b = user();
        fcm.enabled = false;
        var r = postAs(b, "/api/v1/devices", json(Map.of("fcm_token", token(), "device_type", "web"))).andExpect(status().isCreated());
        assertThat(body(r).get("push_available").asBoolean()).isFalse();
        UUID chat = startChat(a, b);
        send(a, chat, "hi").andExpect(status().isCreated());
        deliver();
        flush();
        assertThat(fcm.sent).isEmpty();
    }

    @Test
    void deviceCallsNeedLoginAndOnlyTouchYourOwnDevices() throws Exception {
        User a = user(), b = user();
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/v1/devices").contentType("application/json")
                .content("{\"fcm_token\":\"x\",\"device_type\":\"web\"}")).andExpect(status().isUnauthorized());
        String id = device(a, token());
        deleteAs(b, "/api/v1/devices/" + id).andExpect(status().isNotFound());
        postAs(b, "/api/v1/devices/" + id + "/seen", "{}").andExpect(status().isNotFound());
        postAs(a, "/api/v1/devices", json(Map.of("fcm_token", "", "device_type", "web"))).andExpect(status().isBadRequest());
        postAs(a, "/api/v1/devices", json(Map.of("fcm_token", "x", "device_type", "toaster"))).andExpect(status().isBadRequest());
    }

    @Test
    void aTokenSeenOnAnotherLoginMovesToThatPerson() throws Exception {
        User a = user(), b = user();
        String t = token();
        device(a, t);
        device(b, t); // same browser, new person logged in
        assertThat(LocalSupabase.count("select count(*) from public.user_devices where fcm_token = ? and user_id = ?::uuid", t, b.id())).isEqualTo(1);
        assertThat(LocalSupabase.count("select count(*) from public.user_devices where fcm_token = ?", t)).isEqualTo(1);
    }

    @Test
    void aPersonKeepsAtMostTenDevices() throws Exception {
        User a = user();
        for (int i = 0; i < 12; i++) {
            device(a, token());
        }
        assertThat(LocalSupabase.count("select count(*) from public.user_devices where user_id = ?::uuid", a.id())).isEqualTo(10);
    }
}
