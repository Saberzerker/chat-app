package com.chatapp.outbox;

import java.util.List;
import java.util.Properties;
import java.util.concurrent.TimeUnit;
import org.apache.kafka.clients.producer.KafkaProducer;
import org.apache.kafka.clients.producer.ProducerConfig;
import org.apache.kafka.clients.producer.ProducerRecord;
import org.apache.kafka.common.serialization.StringSerializer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** The one class that talks to Kafka. Key = conversation id, so a chat's events share a partition and keep their order. */
@Component
class KafkaEventSender implements EventSender {

    private static final Logger log = LoggerFactory.getLogger(KafkaEventSender.class);
    private static final int WAIT_MS = 10_000;

    private final String bootstrap;
    private final String topic;
    // Made on first use and again after a failure: the client refuses to even be created while the broker's name does not resolve.
    private KafkaProducer<String, String> producer;

    KafkaEventSender(@Value("${app.kafka.bootstrap-servers:}") String bootstrap, @Value("${app.kafka.topic:chat.events}") String topic) {
        this.bootstrap = bootstrap.trim();
        this.topic = topic;
    }

    @Override
    public boolean enabled() {
        return !bootstrap.isEmpty();
    }

    @Override
    public synchronized int send(List<OutboxEvent> batch) {
        int ok = 0;
        // One at a time, waiting for each: a miss stops the batch, so a later event can never overtake an earlier one.
        // (shortcut: one round trip per event, fine for chat volume; pipeline with max.in.flight=1 if it ever is not.)
        for (OutboxEvent e : batch) {
            try {
                if (producer == null) {
                    producer = new KafkaProducer<>(settings());
                }
                producer.send(new ProducerRecord<>(topic, e.conversationId().toString(), e.toJson())).get(WAIT_MS, TimeUnit.MILLISECONDS);
                ok++;
            } catch (InterruptedException x) {
                Thread.currentThread().interrupt();
                reset(x);
                break;
            } catch (Exception x) {
                reset(x);
                break;
            }
        }
        return ok;
    }

    private void reset(Exception e) {
        log.debug("Kafka is not reachable: {}", e.toString());
        if (producer != null) {
            producer.close(java.time.Duration.ZERO);
            producer = null;
        }
    }

    private Properties settings() {
        Properties p = new Properties();
        p.put(ProducerConfig.BOOTSTRAP_SERVERS_CONFIG, bootstrap);
        p.put(ProducerConfig.KEY_SERIALIZER_CLASS_CONFIG, StringSerializer.class.getName());
        p.put(ProducerConfig.VALUE_SERIALIZER_CLASS_CONFIG, StringSerializer.class.getName());
        p.put(ProducerConfig.ACKS_CONFIG, "all");
        p.put(ProducerConfig.ENABLE_IDEMPOTENCE_CONFIG, "true"); // retries inside the client cannot reorder or duplicate
        // Short waits: the publisher thread gives up quickly and tries again, and a send never waits on any of this.
        p.put(ProducerConfig.MAX_BLOCK_MS_CONFIG, "3000");
        p.put(ProducerConfig.REQUEST_TIMEOUT_MS_CONFIG, "5000");
        p.put(ProducerConfig.DELIVERY_TIMEOUT_MS_CONFIG, "8000");
        p.put(ProducerConfig.LINGER_MS_CONFIG, "0");
        p.put(ProducerConfig.BUFFER_MEMORY_CONFIG, String.valueOf(4 * 1024 * 1024));
        return p;
    }
}
