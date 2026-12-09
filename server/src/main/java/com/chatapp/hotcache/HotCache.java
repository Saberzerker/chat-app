package com.chatapp.hotcache;

import java.util.Optional;
import java.util.concurrent.atomic.AtomicLong;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * What the rest of the server talks to. With no store (Redis off) or a failing one, every call is a quiet miss: Postgres is the
 * truth and chat never waits on Redis. After a failure the store is left alone for {@code app.redis.pause-ms} (30 s), so a dead Redis costs one slow
 * call, not one per request. Values are text; callers must check a hit is still current (see chat/MessageService).
 */
@Component
public class HotCache {

    private static final Logger log = LoggerFactory.getLogger(HotCache.class);

    private final HotStore store;
    private final int ttlSeconds;
    private final long pauseMs;
    private final AtomicLong pausedUntil = new AtomicLong();

    HotCache(ObjectProvider<HotStore> store, @Value("${app.redis.ttl-seconds:3600}") int ttlSeconds,
            @Value("${app.redis.pause-ms:30000}") long pauseMs) {
        this.pauseMs = pauseMs;
        this.store = store.getIfAvailable();
        this.ttlSeconds = ttlSeconds;
    }

    public Optional<String> get(String key) {
        if (!usable()) {
            return Optional.empty();
        }
        try {
            return store.get(key);
        } catch (RuntimeException e) {
            failed(e);
            return Optional.empty();
        }
    }

    public void put(String key, String value) {
        if (usable()) {
            try {
                store.put(key, value, ttlSeconds);
            } catch (RuntimeException e) {
                failed(e);
            }
        }
    }

    public void delete(String key) {
        if (usable()) {
            try {
                store.delete(key);
            } catch (RuntimeException e) {
                failed(e);
            }
        }
    }

    private boolean usable() {
        return store != null && System.currentTimeMillis() >= pausedUntil.get();
    }

    private void failed(RuntimeException e) {
        log.warn("Redis failed, skipping it for {} ms: {}", pauseMs, e.getClass().getSimpleName());
        pausedUntil.set(System.currentTimeMillis() + pauseMs);
    }
}
