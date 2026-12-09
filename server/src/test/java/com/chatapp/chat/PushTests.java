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

    /** One message from a to b with b's device offline; true if a push went out. */
    boolean pushed(User a, User b) throws Exception {
        UUID chat = startChat(a, b);
        send(a, chat, "hi").andExpect(status().isCreated());
        deliver();
        flush();
        return !fcm.sent.isEmpty();
    }

    @Test
    void aMutedChatGetsNothingButOthersStillDo() throws Exception {
        User a = user(), b = user(), c = user();
        device(b, token());
        UUID chat = startChat(a, b);
        UUID other = startChat(c, b);
        LocalSupabase.exec("update public.conversation_members set muted_until = 'infinity' where conversation_id = ?::uuid and user_id = ?::uuid", chat, b.id());
        send(a, chat, "hi").andExpect(status().isCreated());
        send(c, other, "hi").andExpect(status().isCreated());
        deliver();
        flush();
        assertThat(fcm.sent).hasSize(1);
        assertThat(fcm.sent.get(0).push().data()).containsEntry("conversation_id", other.toString());
    }

    @Test
    void aMuteThatHasEndedDoesNotBlockPushes() throws Exception {
        User a = user(), b = user();
        device(b, token());
        UUID chat = startChat(a, b);
        LocalSupabase.exec("update public.conversation_members set muted_until = now() - interval '1 minute' where conversation_id = ?::uuid and user_id = ?::uuid", chat, b.id());
        send(a, chat, "hi").andExpect(status().isCreated());
        deliver();
        flush();
        assertThat(fcm.sent).hasSize(1);
    }

    /** DND on, hours from now-1h to now+1h in UTC (or Tokyo, to prove the zone counts). */
    void dnd(User u, boolean on, int fromHours, int untilHours, String zone) throws Exception {
        java.time.LocalTime now = java.time.LocalTime.now(java.time.ZoneId.of(zone));
        var f = java.time.format.DateTimeFormatter.ofPattern("HH:mm");
        patchAs(u, "/api/v1/me", json(Map.of("dnd", on, "dnd_from", now.plusHours(fromHours).format(f), "dnd_until", now.plusHours(untilHours).format(f), "dnd_timezone", zone)))
                .andExpect(status().isOk());
    }

    @Test
    void doNotDisturbHoursSilenceOnlyInsideTheWindow() throws Exception {
        User a = user(), in = user(), out = user(), off = user();
        device(in, token());
        device(out, token());
        device(off, token());
        dnd(in, true, -1, 1, "UTC");
        dnd(out, true, 2, 4, "UTC");
        dnd(off, false, -1, 1, "UTC"); // switch off: hours do not matter
        for (User b : List.of(in, out, off)) {
            send(a, startChat(a, b), "hi").andExpect(status().isCreated());
        }
        deliver();
        flush();
        assertThat(fcm.sent).hasSize(2);
    }

    @Test
    void doNotDisturbHoursCrossingMidnightAndInOtherZones() throws Exception {
        User a = user(), tokyo = user(), wrongZone = user();
        device(tokyo, token());
        device(wrongZone, token());
        // From 4 hours ahead round the clock to 1 hour ahead: every clock time except the next 3 hours, so "now" is inside, mostly across midnight.
        dnd(tokyo, true, -20, 1, "Asia/Tokyo");
        // A window 3 to 5 hours ahead on Tokyo's clock, but read in UTC (9 hours behind): "now" is outside it.
        patchAs(wrongZone, "/api/v1/me", json(Map.of("dnd", true))).andExpect(status().isOk());
        LocalSupabase.exec("update public.profiles set dnd_from = (now() at time zone 'Asia/Tokyo')::time + interval '3 hours', dnd_until = (now() at time zone 'Asia/Tokyo')::time + interval '5 hours', dnd_timezone = 'UTC' where id = ?::uuid", wrongZone.id());
        send(a, startChat(a, tokyo), "hi").andExpect(status().isCreated());
        send(a, startChat(a, wrongZone), "hi").andExpect(status().isCreated());
        deliver();
        flush();
        // Tokyo person is silenced across midnight; the other is outside (window is hours ahead), so gets a push.
        assertThat(fcm.sent).hasSize(1);
    }

    @Test
    void aMentionPassesDoNotDisturbUnlessTheyTurnedThatOff() throws Exception {
        User a = user(), keeps = user(), refuses = user(), plain = user();
        for (User u : List.of(keeps, refuses, plain)) {
            device(u, token());
            patchAs(u, "/api/v1/me", json(Map.of("dnd", true))).andExpect(status().isOk());
        }
        patchAs(refuses, "/api/v1/me", json(Map.of("dnd_allow_mentions", false))).andExpect(status().isOk());
        String n = LocalSupabase.query("select username from public.profiles where id = ?::uuid", keeps.id());
        String r = LocalSupabase.query("select username from public.profiles where id = ?::uuid", refuses.id());
        UUID chat = UUID.fromString(body(postAs(a, "/api/v1/conversations", json(Map.of("type", "group", "name", "G", "user_ids", List.of(keeps.id(), refuses.id(), plain.id()))))
                .andExpect(status().isCreated())).get("id").asString());
        deliver(); // the group's own system message is not counted
        send(a, chat, "@" + n + " and @" + r + " look").andExpect(status().isCreated());
        deliver();
        flush();
        assertThat(fcm.sent).hasSize(1);
        assertThat(fcm.sent.get(0).push().body()).isEqualTo("mentioned you");
        assertThat(fcm.sent.get(0).push().data()).containsEntry("mention", "true");
    }

    @Test
    void aMentionDoesNotPassAMute() throws Exception {
        User a = user(), b = user();
        device(b, token());
        UUID chat = startChat(a, b);
        LocalSupabase.exec("update public.conversation_members set muted_until = 'infinity' where conversation_id = ?::uuid and user_id = ?::uuid", chat, b.id());
        send(a, chat, "@" + LocalSupabase.query("select username from public.profiles where id = ?::uuid", b.id())).andExpect(status().isCreated());
        deliver();
        flush();
        assertThat(fcm.sent).isEmpty();
    }
}
