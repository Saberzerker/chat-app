package com.chatapp.http;

import static com.chatapp.support.LocalSupabase.API_URL;
import static com.chatapp.support.LocalSupabase.DB_PASSWORD;
import static com.chatapp.support.LocalSupabase.DB_URL;
import static com.chatapp.support.LocalSupabase.DB_USER;
import static com.chatapp.support.LocalSupabase.PUBLISHABLE_KEY;
import static com.chatapp.support.LocalSupabase.SECRET_KEY;
import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/** Oversized bodies are refused with 413 before anything reads them, with or without a length, logged in or not. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class RequestSizeLimitTests {

    static final String SITE = "http://localhost:5173";
    static final HttpClient http = HttpClient.newHttpClient();

    @LocalServerPort
    int port;

    @DynamicPropertySource
    static void props(DynamicPropertyRegistry r) {
        r.add("app.supabase-url", () -> API_URL);
        r.add("app.supabase-publishable-key", () -> PUBLISHABLE_KEY);
        r.add("app.supabase-secret-key", () -> SECRET_KEY);
        r.add("app.site-url", () -> SITE);
        r.add("spring.datasource.url", () -> DB_URL);
        r.add("spring.datasource.username", () -> DB_USER);
        r.add("spring.datasource.password", () -> DB_PASSWORD);
    }

    @org.junit.jupiter.api.AfterAll
    static void cleanUp() {
        com.chatapp.support.Sandboxes.deleteAll();
    }

    /** chunked: no Content-Length, so the server cannot tell the size in advance. */
    int post(String path, String body, boolean chunked, String... headers) throws Exception {
        var publisher = HttpRequest.BodyPublishers.ofString(body);
        var b = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path))
                .POST(chunked ? HttpRequest.BodyPublishers.fromPublisher(publisher) : publisher)
                .header("Content-Type", "application/json");
        for (int i = 0; i < headers.length; i += 2) {
            b.header(headers[i], headers[i + 1]);
        }
        return http.send(b.build(), HttpResponse.BodyHandlers.discarding()).statusCode();
    }

    static String json(int bytes) {
        return "{\"username\":\"alice\",\"pad\":\"" + "x".repeat(bytes) + "\"}";
    }

    @Test
    void authCallsAreCutAtAboutOneKilobyteBeforeTheOriginCheck() throws Exception {
        for (boolean chunked : new boolean[] {false, true}) {
            assertThat(post("/api/v1/auth/demo", json(2000), chunked)).as("no Origin, chunked=" + chunked).isEqualTo(413);
            assertThat(post("/api/v1/auth/demo", json(2000), chunked, "Origin", SITE)).isEqualTo(413);
            assertThat(post("/api/v1/auth/refresh", "x".repeat(2000), chunked, "Origin", SITE)).isEqualTo(413);
        }
        // A chunked body that is small enough still arrives whole: Alice logs in.
        assertThat(post("/api/v1/auth/demo", "{\"username\":\"alice\"}", true, "Origin", SITE)).isEqualTo(200);
        assertThat(post("/api/v1/auth/demo", "{\"username\":\"nobody\"}", true, "Origin", SITE)).isEqualTo(400);
    }

    @Test
    void otherCallsAreCutAtSixtyFourKilobytesEvenWithoutALogin() throws Exception {
        for (boolean chunked : new boolean[] {false, true}) {
            assertThat(post("/api/v1/conversations", "x".repeat(70_000), chunked)).as("chunked=" + chunked).isEqualTo(413);
            assertThat(post("/api/v1/me", "x".repeat(1_000_000), chunked)).isEqualTo(413);
        }
        // The largest honest body: 4000 emoji as escaped JSON (12 bytes each) is under the limit (then 401: no login).
        String worst = "{\"client_id\":\"x\",\"content\":\"" + "\\ud83d\\ude00".repeat(4000) + "\"}";
        assertThat(worst.length()).isLessThan(64 * 1024);
        assertThat(post("/api/v1/conversations/00000000-0000-0000-0000-000000000000/messages", worst, false)).isEqualTo(401);
        assertThat(post("/api/v1/conversations/00000000-0000-0000-0000-000000000000/messages", worst, true)).isEqualTo(401);
    }
}
