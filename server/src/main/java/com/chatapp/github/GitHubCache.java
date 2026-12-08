package com.chatapp.github;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * A small in-memory cache of GitHub answers, bounded by count and by size, least recently used out first. All of
 * the repo viewer goes through this class, so Redis (S4-5) replaces just this one. Keys start with "owner/repo|".
 */
@org.springframework.stereotype.Component
class GitHubCache {

    /** data is null for a remembered "not there" (missing is then the code to repeat). weight is roughly its JSON size. */
    record Entry(Object data, String etag, Instant fetchedAt, String missing, int weight) {
        Entry touched() {
            return new Entry(data, etag, Instant.now(), missing, weight);
        }
    }

    private static final int MAX_ENTRIES = 2000;
    private static final long MAX_WEIGHT = 32L * 1024 * 1024;

    private final LinkedHashMap<String, Entry> map = new LinkedHashMap<>(64, 0.75f, true);
    private long weight;

    synchronized Entry get(String key) {
        return map.get(key);
    }

    synchronized void put(String key, Entry e) {
        Entry old = map.put(key, e);
        weight += e.weight() - (old == null ? 0 : old.weight());
        var it = map.entrySet().iterator();
        while ((map.size() > MAX_ENTRIES || weight > MAX_WEIGHT) && it.hasNext()) {
            Map.Entry<String, Entry> eldest = it.next();
            if (!eldest.getKey().equals(key)) {
                weight -= eldest.getValue().weight();
                it.remove();
            }
        }
    }

    /** Forget everything saved about one repo (it went private or away). */
    synchronized void purgeRepo(String repoKey) {
        map.keySet().removeIf(k -> k.startsWith(repoKey + "|"));
        weight = map.values().stream().mapToLong(Entry::weight).sum();
    }
}
