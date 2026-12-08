package com.chatapp.http;

import static com.chatapp.support.LocalSupabase.API_URL;
import static com.chatapp.support.LocalSupabase.DB_PASSWORD;
import static com.chatapp.support.LocalSupabase.DB_URL;
import static com.chatapp.support.LocalSupabase.DB_USER;
import static org.assertj.core.api.Assertions.assertThat;

import com.chatapp.support.LocalSupabase;
import com.chatapp.support.SupabaseTestUsers;
import com.chatapp.support.SupabaseTestUsers.User;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/**
 * Real HTTP, because MockMvc never runs the error page. Spring sends 400/403/404/405 to /error, and if /error needs
 * a login the logged-in user gets 401 instead.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class ErrorStatusOverHttpTests {

    static final SupabaseTestUsers users = new SupabaseTestUsers();
    static final HttpClient http = HttpClient.newHttpClient();

    @LocalServerPort
    int port;

    @DynamicPropertySource
    static void props(DynamicPropertyRegistry r) {
        r.add("app.supabase-url", () -> API_URL);
        r.add("spring.datasource.url", () -> DB_URL);
        r.add("spring.datasource.username", () -> DB_USER);
        r.add("spring.datasource.password", () -> DB_PASSWORD);
    }

    @AfterAll
    static void cleanUp() {
        users.deleteAll();
    }

    HttpResponse<String> call(String method, String path, String token, String body, String... headers) throws Exception {
        var b = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body))
                .header("Content-Type", "application/json");
        if (token != null) {
            b.header("Authorization", "Bearer " + token);
        }
        for (int i = 0; i < headers.length; i += 2) {
            b.header(headers[i], headers[i + 1]);
        }
        return http.send(b.build(), HttpResponse.BodyHandlers.ofString());
    }

    @Test
    void aLoggedInUserGetsTheRealErrorStatus() throws Exception {
        User a = users.create("{}"), b = users.create("{}");
        String t = a.token();
        assertThat(call("GET", "/api/v1/me", t, null).statusCode()).isEqualTo(200);
        assertThat(call("GET", "/api/v1/me", b.token(), null).statusCode()).isEqualTo(200);

        assertThat(call("PATCH", "/api/v1/me", t, "{\"display_name\":\"   \"}").statusCode()).isEqualTo(400);
        assertThat(call("POST", "/api/v1/conversations", t, "not json").statusCode()).isEqualTo(400);
        assertThat(call("GET", "/api/v1/no-such-page", t, null).statusCode()).isEqualTo(404);
        assertThat(call("GET", "/api/v1/conversations/" + UUID.randomUUID(), t, null).statusCode()).isEqualTo(404);
        assertThat(call("DELETE", "/api/v1/me", t, null).statusCode()).isEqualTo(405);
        // A refused browser origin.
        assertThat(call("GET", "/api/v1/me", t, null, "Origin", "https://evil.example").statusCode()).isEqualTo(403);
        // The server's own 403: a member who left cannot send.
        var chat = LocalSupabase.JSON.readTree(call("POST", "/api/v1/conversations", t,
                LocalSupabase.JSON.writeValueAsString(Map.of("type", "direct", "user_id", b.id()))).body()).get("id").asString();
        LocalSupabase.exec("update public.conversation_members set left_at_seq = 0 where conversation_id = ?::uuid and user_id = ?", chat, a.id());
        var send = call("POST", "/api/v1/conversations/" + chat + "/messages", t,
                LocalSupabase.JSON.writeValueAsString(Map.of("client_id", UUID.randomUUID(), "content", "hi")));
        assertThat(send.statusCode()).isEqualTo(403);

        // Without a login it is still 401, and nobody can read the error page directly.
        assertThat(call("GET", "/api/v1/no-such-page", null, null).statusCode()).isEqualTo(401);
        assertThat(call("GET", "/error", null, null).statusCode()).isEqualTo(401);
    }
}
