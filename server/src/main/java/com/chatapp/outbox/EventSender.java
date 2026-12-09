package com.chatapp.outbox;

import java.util.List;

/** Where outbox events go. KafkaEventSender is the only one; swap it by providing another bean. */
public interface EventSender {

    /** False when no broker is configured: the publisher then does nothing and rows wait (or age out). */
    boolean enabled();

    /** Sends in order and returns how many, counted from the first, the broker confirmed. Never throws: a broker problem is a smaller number. */
    int send(List<OutboxEvent> batch);
}
