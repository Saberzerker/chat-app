package com.chatapp.chat;

import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.event.EventListener;

/** Records every MessageCreated, to check what is announced. Add with @Import(EventSpy.class). */
@TestConfiguration
class EventSpy {

    static final List<MessageCreated> seen = new CopyOnWriteArrayList<>();

    @EventListener
    void on(MessageCreated e) {
        seen.add(e);
    }
}
