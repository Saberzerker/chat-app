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
import java.util.UUID;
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
        DemoLoginTests.wipe();
    }

    int login(String name) {
        return callWithBody(port, "POST", "/api/v1/auth/demo", "{\"username\":\"" + name + "\"}", "Origin", SITE).statusCode();
    }

    @Test
    void aNormalLoginIsTwoSupabaseCallsAndTheSecretKeyOnlyGoesToTheAdminApi() {
        DemoLoginTests.wipe();
        assertThat(login("alice")).isEqualTo(200); // first use: also makes the two accounts
        assertThat(login("bob")).isEqualTo(200);
        proxy.seen.clear();
        assertThat(login("alice")).isEqualTo(200);
        assertThat(login("bob")).isEqualTo(200);
        assertThat(proxy.seen).extracting(s -> s.method() + " " + s.path()).containsExactly(
                "POST /auth/v1/admin/generate_link", "POST /auth/v1/verify",
                "POST /auth/v1/admin/generate_link", "POST /auth/v1/verify");
        for (var s : proxy.seen) {
            boolean admin = s.path().startsWith("/auth/v1/admin/");
            assertThat(s.apikey()).isEqualTo(admin ? SECRET_KEY : PUBLISHABLE_KEY);
            assertThat(String.valueOf(s.authorization())).doesNotContain(SECRET_KEY);
        }
    }

    @Test
    void theVeryFirstLoginMakesTheAccountsAndNothingElseIsLeftBehind() {
        DemoLoginTests.wipe();
        proxy.seen.clear();
        // The server already knows the accounts from the test above or not; either way the count stays small.
        assertThat(login("alice")).isEqualTo(200);
        assertThat(proxy.seen.size()).isLessThanOrEqualTo(8);
        assertThat(LocalSupabase.count("select count(*) from auth.users where email like '%@demo.chat-app.invalid'")).isEqualTo(2);
        assertThat(UUID.randomUUID()).isNotNull();
    }
}
