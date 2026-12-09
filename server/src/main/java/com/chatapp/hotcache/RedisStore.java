package com.chatapp.hotcache;

import java.net.URI;
import java.util.Optional;
import org.springframework.boot.autoconfigure.condition.ConditionalOnExpression;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import redis.clients.jedis.DefaultJedisClientConfig;
import redis.clients.jedis.HostAndPort;
import redis.clients.jedis.RedisClient;

/**
 * Redis through Jedis, only when app.redis.url is set. Short timeouts (a slow Redis must never slow a chat down: 200 ms to connect,
 * 300 ms per command); the pool connects on first use, so a Redis that is down at start does not stop the server.
 */
@Component
@ConditionalOnExpression("!'${app.redis.url:}'.isBlank()")
class RedisStore implements HotStore {

    private final RedisClient redis;

    RedisStore(@Value("${app.redis.url}") String url) {
        URI u = URI.create(url.strip());
        var cfg = DefaultJedisClientConfig.builder().connectionTimeoutMillis(200).socketTimeoutMillis(300).ssl("rediss".equals(u.getScheme()));
        if (u.getUserInfo() != null) {
            String[] up = u.getUserInfo().split(":", 2);
            if (up.length == 2) {
                cfg.user(up[0].isEmpty() ? null : up[0]).password(up[1]);
            } else {
                cfg.password(up[0]);
            }
        }
        this.redis = RedisClient.builder().hostAndPort(new HostAndPort(u.getHost(), u.getPort() < 0 ? 6379 : u.getPort())).clientConfig(cfg.build()).build();
    }

    @Override
    public Optional<String> get(String key) {
        return Optional.ofNullable(redis.get(key));
    }

    @Override
    public void put(String key, String value, int ttlSeconds) {
        redis.setex(key, ttlSeconds, value);
    }

    @Override
    public void delete(String key) {
        redis.del(key);
    }
}
