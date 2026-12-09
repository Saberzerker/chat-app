package com.chatapp.hotcache;

import java.util.Optional;

/** A key-value store with expiry, as far as the hot cache needs one. Implementations may throw; {@link HotCache} swallows that. */
public interface HotStore {

    Optional<String> get(String key);

    void put(String key, String value, int ttlSeconds);

    void delete(String key);
}
