package com.chatapp.auth;

import static com.chatapp.support.AuthHttp.call;
import static com.chatapp.support.AuthHttp.cookieValue;
import static com.chatapp.support.AuthHttp.setCookie;
import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/** Supabase not reachable at all (connection refused): nobody is logged out by it. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class SupabaseDownTests {

    static final String SITE = "http://localhost:5173";

    @LocalServerPort
    int port;

    @DynamicPropertySource
    static void props(DynamicPropertyRegistry r) {
        r.add("app.supabase-url", () -> "http://127.0.0.1:1");
        r.add("spring.datasource.url", () -> "jdbc:postgresql://127.0.0.1:1/none");
        r.add("spring.datasource.username", () -> "nobody");
        r.add("spring.datasource.password", () -> "nothing");
    }

    @Test
    void refreshIs503KeepsTheCookieAndLogoutStillClearsIt() {
        var r = call(port, "POST", "/api/v1/auth/refresh", "Origin", SITE, "Cookie", "__Host-refresh=rt1");
        assertThat(r.statusCode()).isEqualTo(503);
        assertThat(r.headers().firstValue("retry-after")).isPresent();
        assertThat(r.headers().map()).doesNotContainKey("set-cookie");
        var out = call(port, "POST", "/api/v1/auth/logout", "Origin", SITE, "Cookie", "__Host-refresh=rt1");
        assertThat(out.statusCode()).isEqualTo(204);
        assertThat(setCookie(out, "__Host-refresh")).contains("Max-Age=0");
    }

    @Test
    void logoutWithASandboxCookieIsStillQuickWhenTheDatabaseIsDownToo() {
        long t = System.nanoTime();
        var out = call(port, "POST", "/api/v1/auth/logout", "Origin", SITE, "Cookie", "__Host-sandbox=" + "a".repeat(43));
        assertThat(out.statusCode()).isEqualTo(204);
        assertThat(setCookie(out, "__Host-sandbox")).contains("Max-Age=0");
        assertThat((System.nanoTime() - t) / 1_000_000).isLessThan(5000);
    }

    @Test
    void loginStillStartsAndTheCallbackFailsWithTheMarker() {
        var start = call(port, "GET", "/api/v1/auth/login/github");
        assertThat(start.statusCode()).isEqualTo(302);
        var back = call(port, "GET", "/api/v1/auth/callback?code=c", "Cookie", "__Host-login=" + cookieValue(setCookie(start, "__Host-login")));
        assertThat(back.headers().firstValue("location")).contains(SITE + "/?login=failed");
    }
}
