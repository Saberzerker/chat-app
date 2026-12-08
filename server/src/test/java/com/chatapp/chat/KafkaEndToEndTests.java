package com.chatapp.chat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.outbox.OutboxPublisher;
import com.chatapp.support.LocalSupabase;
import com.chatapp.support.SupabaseTestUsers.User;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Properties;
import java.util.UUID;
import org.apache.kafka.clients.consumer.ConsumerConfig;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.consumer.KafkaConsumer;
import org.apache.kafka.common.serialization.StringDeserializer;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;

/**
 * Real Kafka: stopped and started while messages are sent. Only runs through scripts/kafka-e2e.sh (it sets
 * KAFKA_E2E_BOOTSTRAP and KAFKA_E2E_COMPOSE_FILE); it is skipped in the normal suite so that suite needs no Docker.
 */
@EnabledIfEnvironmentVariable(named = "KAFKA_E2E_BOOTSTRAP", matches = ".+")
@TestPropertySource(properties = "app.outbox.poll-ms=3600000")
class KafkaEndToEndTests extends ChatTestBase {

    @DynamicPropertySource
    static void kafka(DynamicPropertyRegistry r) {
        r.add("app.kafka.bootstrap-servers", () -> System.getenv().getOrDefault("KAFKA_E2E_BOOTSTRAP", ""));
    }

    @Autowired
    OutboxPublisher publisher;

    static void compose(String... args) throws Exception {
        List<String> cmd = new ArrayList<>(List.of("docker", "compose", "-f", System.getenv("KAFKA_E2E_COMPOSE_FILE")));
        cmd.addAll(List.of(args));
        assertThat(new ProcessBuilder(cmd).inheritIO().start().waitFor()).isZero();
    }

    @Test
    void chatWorksWhileKafkaIsStoppedAndEverythingArrivesInOrderWhenItReturns() throws Exception {
        LocalSupabase.exec("update public.outbox_events set published_at = now() where published_at is null");
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        Properties p = new Properties();
        p.put(ConsumerConfig.BOOTSTRAP_SERVERS_CONFIG, System.getenv("KAFKA_E2E_BOOTSTRAP"));
        p.put(ConsumerConfig.GROUP_ID_CONFIG, "e2e-" + UUID.randomUUID());
        p.put(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "earliest");
        p.put(ConsumerConfig.KEY_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class.getName());
        p.put(ConsumerConfig.VALUE_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class.getName());
        List<UUID> ids = new ArrayList<>();
        try (KafkaConsumer<String, String> consumer = new KafkaConsumer<>(p)) {
            consumer.subscribe(List.of("chat.events"));
            // Kafka up: the first messages arrive.
            ids.add(sendOne(a, chat, "zq-one"));
            waitUntilSent(chat);
            // Kafka down: sending still answers 201 at once; the publisher fails quietly.
            compose("stop", "kafka");
            for (String t : List.of("zq-two", "zq-three", "zq-four")) {
                long t0 = System.nanoTime();
                ids.add(sendOne(a, chat, t));
                assertThat(Duration.ofNanos(System.nanoTime() - t0)).isLessThan(Duration.ofSeconds(2));
                publisher.publishOnce();
            }
            assertThat(LocalSupabase.count("select count(*) from public.outbox_events where published_at is null and conversation_id = ?", chat)).isEqualTo(3);
            // Kafka back: the backlog drains.
            compose("start", "kafka");
            long deadline = System.currentTimeMillis() + 90_000;
            while (System.currentTimeMillis() < deadline && LocalSupabase.count("select count(*) from public.outbox_events where published_at is null and conversation_id = ?", chat) > 0) {
                publisher.publishOnce();
                Thread.sleep(1000);
            }
            List<String> seen = new ArrayList<>();
            deadline = System.currentTimeMillis() + 30_000;
            while (System.currentTimeMillis() < deadline && seen.stream().filter(j -> j.contains("message.created")).distinct().count() < 4) {
                for (ConsumerRecord<String, String> r : consumer.poll(Duration.ofSeconds(1))) {
                    if (r.key().equals(chat.toString())) {
                        seen.add(r.value());
                    }
                }
            }
            // At-least-once: a repeat is allowed, so keep the first of each id; the order of first arrivals must hold.
            List<String> created = seen.stream().filter(j -> j.contains("message.created")).distinct().toList();
            assertThat(created).hasSize(4);
            for (int i = 0; i < 4; i++) {
                assertThat(created.get(i)).contains(ids.get(i).toString());
            }
            assertThat(String.join("", seen)).doesNotContain("zq-");
        }
    }

    private UUID sendOne(User u, UUID chat, String text) throws Exception {
        return UUID.fromString(body(send(u, chat, text).andExpect(status().isCreated())).get("id").asString());
    }

    private void waitUntilSent(UUID chat) throws Exception {
        long deadline = System.currentTimeMillis() + 60_000;
        while (System.currentTimeMillis() < deadline && LocalSupabase.count("select count(*) from public.outbox_events where published_at is null and conversation_id = ?", chat) > 0) {
            publisher.publishOnce();
            Thread.sleep(500);
        }
    }
}
