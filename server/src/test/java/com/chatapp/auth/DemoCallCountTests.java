package com.chatapp.auth;

import static com.chatapp.support.AuthHttp.callWithBody;
import static com.chatapp.support.LocalSupabase.API_URL;
import static com.chatapp.support.LocalSupabase.DB_PASSWORD;
import static com.chatapp.support.LocalSupabase.DB_URL;
import static com.chatapp.support.LocalSupabase.DB_USER;
import static com.chatapp.support.LocalSupabase.PUBLISHABLE_KEY;
import static com.chatapp.support.LocalSupabase.SECRET_KEY;
import static org.assertj.core.api.Assertions.assertThat;

import com.chatapp.support.CountingProxy;
import com.chatapp.support.LocalSupabase;
import com.chatapp.support.Sandboxes;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/**
 * Supabase's admin calls are slow and rate limited, so a normal login makes exactly two: ask for a one-time link,
 * then use it. The secret key is only ever sent to the admin API. (Tokens carry the real issuer, so the
 * server's own token check is not used here; DemoLoginTests covers that.)
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class DemoCallCountTests {

    static final CountingProxy proxy = new CountingProxy();
    static final String SITE = "http://localhost:5173";

    @LocalServerPort
    int port;

    @DynamicPropertySource
    static void props(DynamicPropertyRegistry r) {
        r.add("app.supabase-url", proxy::url);
        r.add("app.supabase-publishable-key", () -> PUBLISHABLE_KEY);
        r.add("app.supabase-secret-key", () -> SECRET_KEY);
        r.add("app.site-url", () -> SITE);
        r.add("spring.datasource.url", () -> DB_URL);
        r.add("spring.datasource.username", () -> DB_USER);
        r.add("spring.datasource.password", () -> DB_PASSWORD);
    }

    @AfterAll
    static void cleanUp() {
        proxy.close();
        Sandboxes.deleteAll();
    }

    String key;

    int login(String name) {
        var h = new java.util.ArrayList<>(java.util.List.of("Origin", SITE, "X-Forwarded-For", "10.9.8." + (int) (Math.random() * 250)));
        if (key != null) {
            h.addAll(java.util.List.of("Cookie", "__Host-sandbox=" + key));
        }
        var r = callWithBody(port, "POST", "/api/v1/auth/demo", "{\"username\":\"" + name + "\"}", h.toArray(String[]::new));
        String set = com.chatapp.support.AuthHttp.setCookie(r, "__Host-sandbox");
        if (set != null) {
            key = com.chatapp.support.AuthHttp.cookieValue(set);
        }
        return r.statusCode();
    }

    @Test
    void aFirstVisitIsFourSupabaseCallsAndLaterLoginsTwoAndTheSecretKeyOnlyGoesToTheAdminApi() {
        Sandboxes.deleteAll();
        proxy.seen.clear();
        assertThat(login("alice")).isEqualTo(200); // new sandbox: two accounts made, then the login
        assertThat(proxy.seen).extracting(s -> s.method() + " " + s.path()).containsExactly(
                "POST /auth/v1/admin/users", "POST /auth/v1/admin/users", "POST /auth/v1/admin/generate_link", "POST /auth/v1/verify");
        proxy.seen.clear();
        assertThat(login("bob")).isEqualTo(200);
        assertThat(login("alice")).isEqualTo(200);
        assertThat(proxy.seen).extracting(s -> s.method() + " " + s.path()).containsExactly(
                "POST /auth/v1/admin/generate_link", "POST /auth/v1/verify",
                "POST /auth/v1/admin/generate_link", "POST /auth/v1/verify");
        for (var s : proxy.seen) {
            boolean admin = s.path().startsWith("/auth/v1/admin/");
            assertThat(s.apikey()).isEqualTo(admin ? SECRET_KEY : PUBLISHABLE_KEY);
            assertThat(String.valueOf(s.authorization())).doesNotContain(SECRET_KEY);
        }
        assertThat(LocalSupabase.count("select count(*) from auth.users where email like '%@demo.chat-app.invalid'")).isEqualTo(2);
    }
}
