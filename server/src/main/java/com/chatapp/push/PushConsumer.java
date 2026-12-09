package com.chatapp.push;

import com.chatapp.outbox.OutboxEvent;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Properties;
import java.util.UUID;
import org.apache.kafka.clients.consumer.ConsumerConfig;
import org.apache.kafka.clients.consumer.KafkaConsumer;
import org.apache.kafka.common.serialization.StringDeserializer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.SmartLifecycle;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Reads chat.events (group "push") and hands each event to PushService. The only Kafka reader. Off when no broker is set.
 * Offsets are committed after the event is counted, so a crash repeats events, which PushService ignores (it dedupes on id).
 * Kafka down: the loop waits and retries; chat is unaffected and the outbox keeps the events.
 */
@Component
class PushConsumer implements SmartLifecycle {

    private static final Logger log = LoggerFactory.getLogger(PushConsumer.class);
    private static final JsonMapper JSON = JsonMapper.builder().build();

    private final String bootstrap;
    private final String topic;
    private final PushService push;
    private volatile boolean running;
    private Thread thread;

    PushConsumer(@Value("${app.kafka.bootstrap-servers:}") String bootstrap, @Value("${app.kafka.topic:chat.events}") String topic, PushService push) {
        this.bootstrap = bootstrap.trim();
        this.topic = topic;
        this.push = push;
    }

    @Override
    public void start() {
        if (bootstrap.isEmpty()) {
            return;
        }
        running = true;
        thread = new Thread(this::loop, "push-consumer");
        thread.setDaemon(true);
        thread.start();
    }

    @Override
    public void stop() {
        running = false;
        if (thread != null) {
            thread.interrupt();
        }
    }

    @Override
    public boolean isRunning() {
        return running;
    }

    private void loop() {
        while (running) {
            try (KafkaConsumer<String, String> c = new KafkaConsumer<>(settings())) {
                c.subscribe(List.of(topic));
                while (running) {
                    for (var rec : c.poll(Duration.ofSeconds(1))) {
                        push.handle(parse(rec.value()));
                    }
                    c.commitSync();
                }
            } catch (Exception e) {
                if (!running) {
                    return;
                }
                log.warn("The push consumer lost Kafka or the database and will try again in 10 seconds ({})", e.getClass().getSimpleName());
                try {
                    Thread.sleep(10_000);
                } catch (InterruptedException x) {
                    return;
                }
            }
        }
    }

    static OutboxEvent parse(String json) {
        JsonNode n = JSON.readTree(json);
        return new OutboxEvent(n.get("id").asLong(), n.get("type").asString(), UUID.fromString(n.get("conversation_id").asString()),
                n.has("message_id") ? UUID.fromString(n.get("message_id").asString()) : null,
                n.has("user_id") ? UUID.fromString(n.get("user_id").asString()) : null,
                n.has("kind") ? n.get("kind").asString() : null, Instant.parse(n.get("created_at").asString()));
    }

    private Properties settings() {
        Properties p = new Properties();
        p.put(ConsumerConfig.BOOTSTRAP_SERVERS_CONFIG, bootstrap);
        p.put(ConsumerConfig.GROUP_ID_CONFIG, "push");
        p.put(ConsumerConfig.KEY_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class.getName());
        p.put(ConsumerConfig.VALUE_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class.getName());
        p.put(ConsumerConfig.ENABLE_AUTO_COMMIT_CONFIG, "false");
        p.put(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "latest"); // old events are stale pushes
        return p;
    }
}
