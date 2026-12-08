package com.chatapp.auth;

import static com.chatapp.support.AuthHttp.call;
import static com.chatapp.support.AuthHttp.callWithBody;
import static com.chatapp.support.AuthHttp.cookieValue;
import static com.chatapp.support.AuthHttp.setCookie;
import static com.chatapp.support.LocalSupabase.API_URL;
import static com.chatapp.support.LocalSupabase.DB_PASSWORD;
import static com.chatapp.support.LocalSupabase.DB_URL;
import static com.chatapp.support.LocalSupabase.DB_USER;
import static com.chatapp.support.LocalSupabase.PUBLISHABLE_KEY;
import static com.chatapp.support.LocalSupabase.SECRET_KEY;
import static com.chatapp.support.LocalSupabase.count;
import static org.assertj.core.api.Assertions.assertThat;

import com.chatapp.support.LocalSupabase;
import com.chatapp.support.SupabaseTestUsers;
import java.net.http.HttpResponse;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import tools.jackson.databind.JsonNode;

/**
 * The real attack on the shared demo accounts: a visitor logged in as Alice calls Supabase's own PUT /auth/v1/user with
 * a huge "data". Supabase copies user_metadata into every access token, so tokens would outgrow Tomcat's 8 KB header
 * limit and Alice would be locked out for everyone. The migration 20261208025000 keeps the metadata empty.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class DemoMetadataAttackTests {

    static final String SITE = "http://localhost:5173";
    static final UUID ALICE = UUID.fromString("a11ce000-0000-4000-8000-000000000001");
    static final SupabaseTestUsers users = new SupabaseTestUsers();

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

    @AfterAll
    static void cleanUp() {
        users.deleteAll();
    }

    HttpResponse<String> demoAlice() {
        return callWithBody(port, "POST", "/api/v1/auth/demo", "{\"username\":\"alice\"}", "Origin", SITE);
    }

    void assertAliceWorks(HttpResponse<String> login) {
        assertThat(login.statusCode()).as(login.body()).isEqualTo(200);
        String token = LocalSupabase.JSON.readTree(login.body()).get("access_token").asString();
        assertThat(token.length()).isLessThan(4000);
        var me = call(port, "GET", "/api/v1/me", "Authorization", "Bearer " + token);
        assertThat(me.statusCode()).isEqualTo(200);
    }

    @Test
    void hugeMetadataSetThroughSupabaseCannotLockAliceOut() {
        var login = demoAlice();
        assertAliceWorks(login);
        String token = LocalSupabase.JSON.readTree(login.body()).get("access_token").asString();
        String cookie = cookieValue(setCookie(login, "__Host-refresh"));

        // The attack: 20 KB of user_metadata, through Supabase's own API, with Alice's own token.
        var attack = LocalSupabase.request("PUT", "/auth/v1/user", PUBLISHABLE_KEY, token,
                "{\"data\":{\"junk\":\"" + "x".repeat(20_000) + "\"}}");
        assertThat(attack.statusCode()).as("Supabase itself accepts or refuses; either way Alice must keep working").isLessThan(500);
        assertThat(count("select count(*) from auth.users where id = ? and length(raw_user_meta_data::text) > 100", ALICE)).isZero();

        // Refresh with the old session, and a new demo login: both still give a token the API accepts.
        var refreshed = call(port, "POST", "/api/v1/auth/refresh", "Origin", SITE, "Cookie", "__Host-refresh=" + cookie);
        assertAliceWorks(refreshed);
        assertAliceWorks(demoAlice());
    }

    @Test
    void everyoneElsesMetadataStillWorks() {
        var u = users.create("{\"user_name\":\"octo\",\"full_name\":\"Octo Cat\"}");
        var r = LocalSupabase.request("PUT", "/auth/v1/user", PUBLISHABLE_KEY, u.token(), "{\"data\":{\"extra\":\"kept\"}}");
        assertThat(r.statusCode()).isEqualTo(200);
        JsonNode meta = LocalSupabase.JSON.readTree(r.body()).get("user_metadata");
        assertThat(meta.get("extra").asString()).isEqualTo("kept");
        assertThat(meta.get("user_name").asString()).isEqualTo("octo");
    }
}
