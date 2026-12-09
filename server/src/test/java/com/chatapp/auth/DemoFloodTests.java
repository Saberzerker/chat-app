package com.chatapp.auth;

import static com.chatapp.support.AuthHttp.callWithBody;
import static com.chatapp.support.LocalSupabase.DB_PASSWORD;
import static com.chatapp.support.LocalSupabase.DB_URL;
import static com.chatapp.support.LocalSupabase.DB_USER;
import static org.assertj.core.api.Assertions.assertThat;

import com.chatapp.support.FakeSupabase;
import com.chatapp.support.FakeSupabase.Reply;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/** 100 demo logins at once while Supabase is slow: only a few may wait, the rest are turned away at once with 503. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class DemoFloodTests {

    static final FakeSupabase fake = new FakeSupabase();
    static final String SITE = "http://localhost:5173";

    @LocalServerPort
    int port;

    @DynamicPropertySource
    static void props(DynamicPropertyRegistry r) {
        r.add("app.supabase-url", fake::url);
        r.add("app.site-url", () -> SITE);
        r.add("app.supabase-timeout-seconds", () -> 5);
        r.add("spring.datasource.url", () -> DB_URL);
        r.add("spring.datasource.username", () -> DB_USER);
        r.add("spring.datasource.password", () -> DB_PASSWORD);
    }

    @AfterAll
    static void cleanUp() {
        fake.close();
        com.chatapp.support.Sandboxes.deleteAll();
    }

    @Test
    void aFloodOfDemoLoginsIsMostlyRefusedAtOnce() throws Exception {
        fake.answerWith(Reply.slow(2500));
        var pool = Executors.newFixedThreadPool(100);
        try {
            List<Future<long[]>> all = new ArrayList<>();
            for (int i = 0; i < 100; i++) {
                String name = i % 2 == 0 ? "alice" : "bob";
                all.add(pool.submit(() -> {
                    long t = System.nanoTime();
                    var r = callWithBody(port, "POST", "/api/v1/auth/demo", "{\"username\":\"" + name + "\"}", "Origin", SITE);
                    assertThat(r.statusCode()).isIn(503, 429); // busy, or this address already made its five
                    assertThat(r.headers().firstValue("retry-after")).isPresent();
                    return new long[] {(System.nanoTime() - t) / 1_000_000};
                }));
            }
            long quick = 0;
            for (var f : all) {
                if (f.get()[0] < 1500) {
                    quick++;
                }
            }
            // At most 10 may be in progress or waiting; everyone else is answered without waiting for Supabase.
            assertThat(quick).isGreaterThanOrEqualTo(85);
        } finally {
            pool.shutdownNow();
        }
    }
}
