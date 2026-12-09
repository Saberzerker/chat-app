package com.chatapp.chat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.outbox.EventSender;
import com.chatapp.outbox.OutboxEvent;
import com.chatapp.outbox.OutboxPublisher;
import com.chatapp.support.LocalSupabase;
import com.chatapp.support.SupabaseTestUsers.User;
import java.util.List;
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

/** S4-6: the publisher sends unsent rows in order, never blocks a send, and survives Kafka going away. A fake stands in for Kafka. */
@Import(OutboxPublisherTests.Fake.class)
@TestPropertySource(properties = "app.outbox.poll-ms=3600000") // the tests call publishOnce() themselves
class OutboxPublisherTests extends ChatTestBase {

    /** key (conversation id) + JSON, as Kafka would get them. */
    record Sent(String key, String json) {}

    static class FakeSender implements EventSender {
        volatile boolean down;
        volatile int failAfter = Integer.MAX_VALUE; // deliver this many of a batch, then fail
        final List<Sent> delivered = new CopyOnWriteArrayList<>();

        public boolean enabled() {
            return true;
        }

        public int send(List<OutboxEvent> batch) {
            int n = 0;
            for (OutboxEvent e : batch) {
                if (down || n >= failAfter) {
                    break;
                }
                delivered.add(new Sent(e.conversationId().toString(), e.toJson()));
                n++;
            }
            return n;
        }
    }

    @TestConfiguration
    static class Fake {
        @Bean
        @Primary
        FakeSender fakeSender() {
            return new FakeSender();
        }
    }

    @Autowired
    FakeSender kafka;
    @Autowired
    OutboxPublisher publisher;

    @BeforeEach
    void reset() {
        LocalSupabase.exec("update public.outbox_events set published_at = now() where published_at is null");
        kafka.down = false;
        kafka.failAfter = Integer.MAX_VALUE;
        kafka.delivered.clear();
    }

    List<String> mine(UUID chat) {
        return kafka.delivered.stream().filter(s -> s.key().equals(chat.toString())).map(Sent::json).toList();
    }

    @Test
    void sendsEachRowOnceKeyedByConversationAndNeverCarriesText() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID m = UUID.fromString(body(send(a, chat, "TOP-SECRET-TEXT").andExpect(status().isCreated())).get("id").asString());
        patchAs(a, "/api/v1/messages/" + m, json(java.util.Map.of("content", "ALSO-SECRET"))).andExpect(status().isOk());
        publisher.publishOnce();
        publisher.publishOnce(); // nothing left, nothing is sent twice
        List<String> got = mine(chat);
        assertThat(got).hasSize(4); // two member.added, message.created, message.edited
        assertThat(got.get(2)).contains("\"type\":\"message.created\"", "\"conversation_id\":\"" + chat + "\"", "\"message_id\":\"" + m + "\"",
                "\"user_id\":\"" + a.id() + "\"", "\"kind\":\"text\"");
        assertThat(String.join("", got)).doesNotContain("SECRET");
        assertThat(LocalSupabase.count("select count(*) from public.outbox_events where published_at is null and conversation_id = ?", chat)).isZero();
    }

    @Test
    void kafkaDownDoesNotStopChatAndNothingIsLostWhenItReturns() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        kafka.down = true;
        for (int i = 1; i <= 5; i++) {
            send(a, chat, "m" + i).andExpect(status().isCreated());
            publisher.publishOnce(); // fails quietly every time
        }
        assertThat(mine(chat)).isEmpty();
        assertThat(LocalSupabase.count("select count(*) from public.outbox_events where published_at is null and conversation_id = ?", chat)).isEqualTo(7);
        kafka.down = false;
        publisher.publishOnce();
        List<String> got = mine(chat);
        assertThat(got).hasSize(7);
        assertThat(got.stream().filter(j -> j.contains("message.created")).count()).isEqualTo(5);
    }

    @Test
    void aBatchThatFailsHalfWayResumesFromTheFirstUnsentRowInOrder() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        List<UUID> ids = new java.util.ArrayList<>();
        for (int i = 0; i < 6; i++) {
            ids.add(UUID.fromString(body(send(a, chat, "m" + i).andExpect(status().isCreated())).get("id").asString()));
        }
        kafka.failAfter = 4; // 2 member.added + the first 2 messages
        publisher.publishOnce();
        kafka.failAfter = Integer.MAX_VALUE;
        publisher.publishOnce();
        List<String> created = mine(chat).stream().filter(j -> j.contains("message.created")).toList();
        assertThat(created).hasSize(6);
        for (int i = 0; i < 6; i++) {
            assertThat(created.get(i)).contains(ids.get(i).toString());
        }
    }

    @Test
    void oldRowsAreCleanedUpAndTheBacklogHasAnAgeLimit() throws Exception {
        UUID owner = user().id();
        UUID chat = UUID.randomUUID();
        LocalSupabase.exec("insert into public.conversations (id, type, created_by) values (?, 'group', ?)", chat, owner);
        String ins = "insert into public.outbox_events (event_type, conversation_id, message_id, created_at, published_at) values ('message.created', ?, gen_random_uuid(), now() - ?::interval, ";
        LocalSupabase.exec(ins + "now() - ?::interval)", chat, "3 days", "2 days");  // delivered long ago: removed
        LocalSupabase.exec(ins + "now() - ?::interval)", chat, "3 hours", "2 hours"); // delivered recently: kept
        LocalSupabase.exec(ins + "null)", chat, "30 days");                           // never sent, far too old: dropped
        LocalSupabase.exec(ins + "null)", chat, "1 hour");                            // waiting: kept
        publisher.cleanUp();
        assertThat(LocalSupabase.count("select count(*) from public.outbox_events where conversation_id = ?", chat)).isEqualTo(2);
        assertThat(LocalSupabase.count("select count(*) from public.outbox_events where conversation_id = ? and published_at is null", chat)).isEqualTo(1);
        LocalSupabase.exec("delete from public.conversations where id = ?", chat);
    }
}
