package com.chatapp.auth;

import static com.chatapp.support.AuthHttp.call;
import static com.chatapp.support.AuthHttp.cookieValue;
import static com.chatapp.support.AuthHttp.setCookie;
import static com.chatapp.support.LocalSupabase.API_URL;
import static com.chatapp.support.LocalSupabase.DB_PASSWORD;
import static com.chatapp.support.LocalSupabase.DB_URL;
import static com.chatapp.support.LocalSupabase.DB_USER;
import static com.chatapp.support.LocalSupabase.PUBLISHABLE_KEY;
import static org.assertj.core.api.Assertions.assertThat;

import com.chatapp.support.LocalSupabase;
import java.net.http.HttpResponse;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import tools.jackson.databind.JsonNode;

/** Refresh and logout against the real local Supabase, with real users and real rotating refresh tokens, over real HTTP. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class SessionWithRealSupabaseTests {

    static final String SITE = "http://localhost:5173";
    static final List<UUID> created = new ArrayList<>();

    @LocalServerPort
    int port;

    @DynamicPropertySource
    static void props(DynamicPropertyRegistry r) {
        r.add("app.supabase-url", () -> API_URL);
        r.add("app.supabase-publishable-key", () -> PUBLISHABLE_KEY);
        r.add("app.site-url", () -> SITE);
        r.add("spring.datasource.url", () -> DB_URL);
        r.add("spring.datasource.username", () -> DB_USER);
        r.add("spring.datasource.password", () -> DB_PASSWORD);
    }

    @AfterAll
    static void cleanUp() {
        LocalSupabase.deleteUsers(created);
    }

    record Login(String email, String password) {
        /** A fresh Supabase session (like one more device); returns its refresh token. */
        JsonNode newDevice() {
            return LocalSupabase.send("POST", "/auth/v1/token?grant_type=password", PUBLISHABLE_KEY, null,
                    "{\"email\":\"" + email + "\",\"password\":\"" + password + "\"}", 200);
        }
    }

    static Login newUser() {
        String email = "t-" + UUID.randomUUID() + "@example.test", password = "Pw-" + UUID.randomUUID();
        created.add(LocalSupabase.createUser(email, password, "{}"));
        return new Login(email, password);
    }

    HttpResponse<String> refresh(String token) {
        return call(port, "POST", "/api/v1/auth/refresh", "Origin", SITE, "Cookie", "__Host-refresh=" + token);
    }

    HttpResponse<String> logout(String token) {
        return call(port, "POST", "/api/v1/auth/logout", "Origin", SITE, "Cookie", "__Host-refresh=" + token);
    }

    @Test
    void refreshGivesAWorkingAccessTokenAndRotatesTheCookie() {
        String rt = newUser().newDevice().get("refresh_token").asString();
        var r = refresh(rt);
        assertThat(r.statusCode()).isEqualTo(200);
        JsonNode body = LocalSupabase.JSON.readTree(r.body());
        assertThat(body.propertyNames()).containsExactlyInAnyOrder("access_token", "expires_in");
        assertThat(body.get("expires_in").asInt()).isBetween(3000, 3600);
        assertThat(r.body()).doesNotContain(rt);
        String cookie = setCookie(r, "__Host-refresh");
        assertThat(cookie).contains("Path=/", "Max-Age=604800", "Secure", "HttpOnly", "SameSite=Strict").doesNotContain("Domain");
        assertThat(cookieValue(cookie)).isNotEqualTo(rt);
        // The access token is accepted by the API (this also makes the profile), and the new cookie keeps working.
        var me = call(port, "GET", "/api/v1/me", "Authorization", "Bearer " + body.get("access_token").asString());
        assertThat(me.statusCode()).isEqualTo(200);
        assertThat(refresh(cookieValue(cookie)).statusCode()).isEqualTo(200);
    }

    @Test
    void twoTabsRefreshingAtTheSameMomentBothWorkAndEndWithTheSameCookie() throws Exception {
        String rt = newUser().newDevice().get("refresh_token").asString();
        var pool = Executors.newFixedThreadPool(6);
        try {
            List<Callable<HttpResponse<String>>> calls = new ArrayList<>();
            for (int i = 0; i < 6; i++) {
                calls.add(() -> refresh(rt));
            }
            List<String> cookies = new ArrayList<>();
            for (Future<HttpResponse<String>> f : pool.invokeAll(calls)) {
                assertThat(f.get().statusCode()).isEqualTo(200);
                cookies.add(cookieValue(setCookie(f.get(), "__Host-refresh")));
            }
            assertThat(cookies).as("every tab is handed the same new cookie").hasSize(6).containsOnly(cookies.get(0));
            // A tab that still held the old cookie asks later: still fine, and gets the same newest cookie.
            var late = refresh(rt);
            assertThat(late.statusCode()).isEqualTo(200);
            assertThat(cookieValue(setCookie(late, "__Host-refresh"))).isEqualTo(cookies.get(0));
        } finally {
            pool.shutdown();
        }
    }

    @Test
    void logoutEndsThisDevicesSessionOnlyAndTheOldAccessTokenLivesUntilItExpires() {
        Login user = newUser();
        String thisDevice = user.newDevice().get("refresh_token").asString();
        String otherDevice = user.newDevice().get("refresh_token").asString();
        String accessBefore = LocalSupabase.JSON.readTree(refresh(thisDevice).body()).get("access_token").asString();
        // That refresh rotated this device's token; the cookie now holds the newer one.
        String current = cookieValue(setCookie(refresh(thisDevice), "__Host-refresh"));

        var out = logout(current);
        assertThat(out.statusCode()).isEqualTo(204);
        assertThat(setCookie(out, "__Host-refresh")).contains("Max-Age=0", "Secure", "HttpOnly", "SameSite=Strict");
        assertThat(out.body()).isEmpty();

        var again = refresh(current);
        assertThat(again.statusCode()).isEqualTo(401);
        assertThat(setCookie(again, "__Host-refresh")).contains("Max-Age=0");
        assertThat(refresh(otherDevice).statusCode()).as("other devices stay logged in").isEqualTo(200);
        assertThat(logout(current).statusCode()).as("logging out twice is fine").isEqualTo(204);
        // Spring only checks the token's signature and expiry, so a token issued before logout still works until it expires (1 hour).
        assertThat(call(port, "GET", "/api/v1/me", "Authorization", "Bearer " + accessBefore).statusCode()).isEqualTo(200);
    }

    @Test
    void aCookieSupabaseDoesNotKnowIs401AndIsCleared() {
        for (String junk : List.of("abcdefghijkl", "x", "not-a-real-token-at-all", "A".repeat(100))) {
            var r = refresh(junk);
            assertThat(r.statusCode()).as(junk).isEqualTo(401);
            assertThat(setCookie(r, "__Host-refresh")).contains("Max-Age=0");
            assertThat(logout(junk).statusCode()).isEqualTo(204);
        }
    }
}
