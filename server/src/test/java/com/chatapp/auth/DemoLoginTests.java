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
import static com.chatapp.support.LocalSupabase.exec;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.chatapp.support.LocalSupabase;
import com.chatapp.support.SupabaseTestUsers;
import java.net.http.HttpResponse;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import tools.jackson.databind.JsonNode;

/**
 * POST /auth/demo against the real local Supabase, over real HTTP. Every test starts with the demo accounts wiped
 * (while the server still believes they exist), so each one also proves the self-healing.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class DemoLoginTests {

    static final String SITE = "http://localhost:5173";
    static final UUID ALICE = UUID.fromString("a11ce000-0000-4000-8000-000000000001");
    static final UUID BOB = UUID.fromString("b0b00000-0000-4000-8000-000000000002");
    static final String KEY = ALICE + ":" + BOB;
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

    /** Removes every trace of the demo accounts, as an accident or a manual delete in the dashboard would. */
    static void wipe() {
        exec("delete from public.conversations where direct_key = ?", KEY);
        exec("delete from auth.users where id in (?, ?) or email like '%@demo.chat-app.invalid'", ALICE, BOB);
    }

    @BeforeEach
    void start() {
        wipe();
    }

    @AfterAll
    static void cleanUp() {
        wipe();
        users.deleteAll();
    }

    HttpResponse<String> demoRaw(String body, String... more) {
        var headers = new ArrayList<String>(List.of("Origin", SITE));
        headers.addAll(List.of(more));
        return callWithBody(port, "POST", "/api/v1/auth/demo", body, headers.toArray(String[]::new));
    }

    HttpResponse<String> demo(String name) {
        return demoRaw("{\"username\":\"" + name + "\"}");
    }

    JsonNode ok(HttpResponse<String> r) {
        assertThat(r.statusCode()).as(r.body()).isEqualTo(200);
        return LocalSupabase.JSON.readTree(r.body());
    }

    JsonNode me(String accessToken) {
        var r = call(port, "GET", "/api/v1/me", "Authorization", "Bearer " + accessToken);
        assertThat(r.statusCode()).isEqualTo(200);
        return LocalSupabase.JSON.readTree(r.body());
    }

    HttpResponse<String> refresh(String cookie) {
        return call(port, "POST", "/api/v1/auth/refresh", "Origin", SITE, "Cookie", "__Host-refresh=" + cookie);
    }

    void assertFullyCreated() {
        assertThat(count("select count(*) from auth.users where id in (?, ?)", ALICE, BOB)).isEqualTo(2);
        assertThat(count("select count(*) from auth.users where email like '%@demo.chat-app.invalid'")).isEqualTo(2);
        assertThat(count("select count(*) from public.profiles where (id = ? and username = 'alice') or (id = ? and username = 'bob')", ALICE, BOB)).isEqualTo(2);
        assertThat(count("select count(*) from public.conversations where direct_key = ? and type = 'direct'", KEY)).isEqualTo(1);
        assertThat(count("select count(*) from public.conversation_members m join public.conversations c on c.id = m.conversation_id where c.direct_key = ?", KEY)).isEqualTo(2);
        assertThat(count("select count(*) from public.conversations where created_by in (?, ?)", ALICE, BOB)).isEqualTo(1);
    }

    long samples() {
        return count("select count(*) from public.messages m join public.conversations c on c.id = m.conversation_id where c.direct_key = ?", KEY);
    }

    // ---- the call ----

    @ParameterizedTest
    @ValueSource(strings = {"alice", "bob"})
    void bothDemoAccountsLogInLikeRefreshDoes(String name) {
        var r = demo(name);
        JsonNode body = ok(r);
        assertThat(body.propertyNames()).containsExactlyInAnyOrder("access_token", "expires_in");
        assertThat(body.get("expires_in").asInt()).isPositive();
        assertThat(r.headers().firstValue("cache-control")).contains("no-store");
        String cookie = setCookie(r, "__Host-refresh");
        assertThat(cookie).contains("HttpOnly", "Secure", "SameSite=Strict", "Path=/", "Max-Age=604800").doesNotContain("Domain");
        assertThat(r.body()).doesNotContain(cookieValue(cookie));
        // The token works on the API, as the right account.
        JsonNode profile = me(body.get("access_token").asString());
        assertThat(profile.get("username").asString()).isEqualTo(name);
        assertThat(profile.get("id").asString()).isEqualTo((name.equals("alice") ? ALICE : BOB).toString());
        // And the cookie works for refresh.
        assertThat(refresh(cookieValue(cookie)).statusCode()).isEqualTo(200);
    }

    @ParameterizedTest
    @ValueSource(strings = {"carol", "ALICE", "Bob", " alice", "alice ", "", "alice\\u0000", "admin", "a11ce000-0000-4000-8000-000000000001", "..", "alice,bob"})
    void anyOtherNameIsRefusedAndCreatesNothing(String name) {
        var r = demo(name);
        assertThat(r.statusCode()).isEqualTo(400);
        assertThat(r.headers().map()).doesNotContainKey("set-cookie");
        assertThat(count("select count(*) from auth.users where id in (?, ?)", ALICE, BOB)).isZero();
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "{}", "[]", "\"alice\"", "alice", "{\"username\":null}", "{\"username\":7}", "{\"username\":[\"alice\"]}", "{\"username\":{\"a\":1}}", "{\"name\":\"alice\"}", "{"})
    void aBodyThatDoesNotNameAliceOrBobIsRefused(String body) {
        var r = demoRaw(body);
        assertThat(r.statusCode()).isEqualTo(400);
        assertThat(r.headers().map()).doesNotContainKey("set-cookie");
        assertThat(count("select count(*) from auth.users where id in (?, ?)", ALICE, BOB)).isZero();
    }

    @Test
    void onlyOurWebsiteMayCallItAndNothingIsCreatedOtherwise() {
        for (var r : List.of(
                callWithBody(port, "POST", "/api/v1/auth/demo", "{\"username\":\"alice\"}"),
                callWithBody(port, "POST", "/api/v1/auth/demo", "{\"username\":\"alice\"}", "Origin", "https://evil.example"),
                callWithBody(port, "POST", "/api/v1/auth/demo", "{\"username\":\"alice\"}", "Origin", SITE + ".evil.example"),
                callWithBody(port, "POST", "/api/v1/auth/demo", "{\"username\":\"alice\"}", "Origin", "null"))) {
            assertThat(r.statusCode()).isEqualTo(403);
            assertThat(r.headers().map()).doesNotContainKey("set-cookie");
        }
        assertThat(call(port, "GET", "/api/v1/auth/demo", "Origin", SITE).statusCode()).isGreaterThanOrEqualTo(400);
        assertThat(count("select count(*) from auth.users where id in (?, ?)", ALICE, BOB)).isZero();
    }

    // ---- creating things once ----

    @Test
    void manyPeopleAtOnceOnAnEmptySystemGetOneOfEverything() throws Exception {
        var pool = Executors.newFixedThreadPool(24);
        try {
            List<Future<HttpResponse<String>>> all = new ArrayList<>();
            for (int i = 0; i < 24; i++) {
                String name = i % 2 == 0 ? "alice" : "bob";
                Callable<HttpResponse<String>> c = () -> demo(name);
                all.add(pool.submit(c));
            }
            var cookies = new java.util.HashSet<String>();
            for (int i = 0; i < all.size(); i++) {
                var r = all.get(i).get();
                JsonNode body = ok(r);
                assertThat(me(body.get("access_token").asString()).get("username").asString()).isEqualTo(i % 2 == 0 ? "alice" : "bob");
                cookies.add(cookieValue(setCookie(r, "__Host-refresh")));
            }
            assertThat(cookies).hasSize(24); // one session each
        } finally {
            pool.shutdownNow();
        }
        assertFullyCreated();
        assertThat(samples()).isEqualTo(6);
        assertThat(count("select count(distinct seq) from public.messages m join public.conversations c on c.id = m.conversation_id where c.direct_key = ? and seq between 1 and 6", KEY)).isEqualTo(6);
        assertThat(count("select count(distinct sender_id) from public.messages m join public.conversations c on c.id = m.conversation_id where c.direct_key = ?", KEY)).isEqualTo(2);
        assertThat(count("select last_seq from public.conversations where direct_key = ?", KEY)).isEqualTo(6);
        assertThat(count("select count(*) from public.messages m join public.conversations c on c.id = m.conversation_id where c.direct_key = ? and (m.content is null or btrim(m.content) = '' or m.kind <> 'text')", KEY)).isZero();
        // Only the 1-1: no groups, no repo rooms.
        assertThat(count("select count(*) from public.conversations where type <> 'direct' and created_by in (?, ?)", ALICE, BOB)).isZero();
    }

    @Test
    void messagesFromVisitorsStayAndTheSamplesAreNotAddedAgain() {
        String token = ok(demo("alice")).get("access_token").asString();
        UUID chatId = chatId();
        var sent = callWithBody(port, "POST", "/api/v1/conversations/" + chatId + "/messages",
                "{\"client_id\":\"" + UUID.randomUUID() + "\",\"content\":\"hello from a visitor\"}", "Authorization", "Bearer " + token);
        assertThat(sent.statusCode()).isEqualTo(201);
        for (String name : List.of("bob", "alice", "bob", "alice")) {
            ok(demo(name));
        }
        assertThat(samples()).isEqualTo(7);
        assertThat(count("select count(*) from public.messages where content = 'hello from a visitor'")).isEqualTo(1);
        assertThat(count("select count(*) from public.conversations where direct_key = ?", KEY)).isEqualTo(1);
    }

    UUID chatId() {
        try (var c = LocalSupabase.db(); var ps = c.prepareStatement("select id from public.conversations where direct_key = ?")) {
            ps.setString(1, KEY);
            try (var rs = ps.executeQuery()) {
                rs.next();
                return rs.getObject(1, UUID.class);
            }
        } catch (java.sql.SQLException e) {
            throw new IllegalStateException(e);
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"chat", "chat and profiles", "chat and accounts", "everything"})
    void deletingPartsByAccidentHealsOnTheNextLogin(String what) {
        ok(demo("alice"));
        assertFullyCreated();
        exec("delete from public.conversations where direct_key = ?", KEY);
        if (what.equals("chat and profiles")) {
            exec("delete from public.profiles where id in (?, ?)", ALICE, BOB);
        }
        if (what.equals("chat and accounts") || what.equals("everything")) {
            exec("delete from auth.users where id in (?, ?)", ALICE, BOB);
        }
        // One account only is enough to heal both, because they share the chat.
        JsonNode body = ok(demo("bob"));
        assertThat(me(body.get("access_token").asString()).get("id").asString()).isEqualTo(BOB.toString());
        assertFullyCreated();
        assertThat(samples()).isEqualTo(6);
        assertThat(me(ok(demo("alice")).get("access_token").asString()).get("id").asString()).isEqualTo(ALICE.toString());
    }

    @Test
    void demoProfilesCannotBeEditedAndALaterLoginPutsBackTheStandardOnes() {
        String token = ok(demo("alice")).get("access_token").asString();
        // Someone changed them before the lock existed.
        exec("update public.profiles set display_name = 'Hacked', bio = 'visited' where id = ?", ALICE);
        exec("update public.profiles set bio = 'visited' where id = ?", BOB);
        var patch = callWithBody(port, "PATCH", "/api/v1/me", "{\"display_name\":\"Mallory\",\"bio\":\"x\"}", "Authorization", "Bearer " + token);
        assertThat(patch.statusCode()).isEqualTo(403);
        assertThat(count("select count(*) from public.profiles where id = ? and display_name = 'Hacked' and bio = 'visited'", ALICE)).isEqualTo(1);
        assertThat(call(port, "GET", "/api/v1/me", "Authorization", "Bearer " + token).statusCode()).isEqualTo(200);
        // Logging in as either account repairs both.
        ok(demo("alice"));
        assertThat(count("select count(*) from public.profiles where id = ? and display_name = 'Alice' and bio is null", ALICE)).isEqualTo(1);
        assertThat(count("select count(*) from public.profiles where id = ? and display_name = 'Bob' and bio is null", BOB)).isEqualTo(1);
    }

    // ---- real people never collide with them ----

    @Test
    void aGithubUserNamedAliceNeverGetsOrBlocksTheDemoName() {
        // Before the demo accounts exist ...
        var real = users.create("{}");
        SupabaseTestUsers.addGithubIdentity(real.id(), "alice", "Alice Real");
        JsonNode first = LocalSupabase.JSON.readTree(call(port, "GET", "/api/v1/me", "Authorization", "Bearer " + real.token()).body());
        assertThat(first.get("username").asString()).isNotEqualTo("alice").startsWith("alice-");
        assertThat(first.get("github_username").asString()).isEqualTo("alice");
        // ... and the demo account still gets its name, and is not mixed up with the real one.
        JsonNode demoMe = me(ok(demo("alice")).get("access_token").asString());
        assertThat(demoMe.get("username").asString()).isEqualTo("alice");
        assertThat(demoMe.get("id").asString()).isEqualTo(ALICE.toString());
        assertThat(demoMe.get("id").asString()).isNotEqualTo(real.id().toString());
        // After: a GitHub "bob" does not get it either.
        var bob = users.create("{}");
        SupabaseTestUsers.addGithubIdentity(bob.id(), "bob", "Bob Real");
        assertThat(LocalSupabase.JSON.readTree(call(port, "GET", "/api/v1/me", "Authorization", "Bearer " + bob.token()).body()).get("username").asString()).startsWith("bob-");
    }

    @Test
    void theDatabaseItselfRefusesTheNamesForAnyoneElse() {
        UUID other = users.create("{}").id();
        assertThatThrownBy(() -> exec("insert into public.profiles (id, username, display_name) values (?, 'alice', 'x')", other)).hasMessageContaining("profiles_demo_usernames");
        assertThatThrownBy(() -> exec("insert into public.profiles (id, username, display_name) values (?, 'bob', 'x')", other)).hasMessageContaining("profiles_demo_usernames");
    }

    // ---- strangers sharing the accounts ----

    @Test
    void whatVisitorsDoWithAlicesTokenNeverBreaksDemoLoginOrSignsAnyoneInAsSomeoneElse() {
        var a = demo("alice");
        JsonNode visitor = ok(a);
        String token = visitor.get("access_token").asString();
        String otherCookie = cookieValue(setCookie(demo("alice"), "__Host-refresh"));
        // Anything Supabase's own API lets a token holder do to the account.
        LocalSupabase.request("PUT", "/auth/v1/user", PUBLISHABLE_KEY, token, "{\"email\":\"hijack@example.test\"}");
        LocalSupabase.request("PUT", "/auth/v1/user", PUBLISHABLE_KEY, token, "{\"password\":\"Sup3rsecret-pw-1\"}");
        LocalSupabase.request("PUT", "/auth/v1/user", PUBLISHABLE_KEY, token, "{\"data\":{\"username\":\"bob\",\"user_name\":\"bob\",\"full_name\":\"Evil\"}}");
        LocalSupabase.request("POST", "/auth/v1/logout?scope=global", PUBLISHABLE_KEY, token, null);
        // Demo login still works for both and gives the right accounts.
        for (var name : List.of("alice", "bob", "alice")) {
            JsonNode who = me(ok(demo(name)).get("access_token").asString());
            assertThat(who.get("username").asString()).isEqualTo(name);
            assertThat(who.get("id").asString()).isEqualTo((name.equals("alice") ? ALICE : BOB).toString());
        }
        // Known limit: a global logout also ended the other visitor's session; they press the button again.
        assertThat(refresh(otherCookie).statusCode()).isEqualTo(401);
        assertThat(count("select count(*) from auth.users where email like '%@demo.chat-app.invalid'")).isEqualTo(2);
        assertThat(count("select count(*) from public.profiles where username in ('alice', 'bob')")).isEqualTo(2);
    }

    @Test
    void anEmailThatMovedAwayFromTheDemoAccountIsPutBackAndNoSecondAccountIsLeft() {
        ok(demo("alice"));
        exec("update auth.users set email = 'moved@example.test' where id = ?", ALICE);
        JsonNode who = me(ok(demo("alice")).get("access_token").asString());
        assertThat(who.get("id").asString()).isEqualTo(ALICE.toString());
        assertThat(count("select count(*) from auth.users where email = 'alice@demo.chat-app.invalid' and id = ?", ALICE)).isEqualTo(1);
        assertThat(count("select count(*) from auth.users where email like '%@demo.chat-app.invalid'")).isEqualTo(2);
        assertThat(count("select count(*) from auth.users where email = 'moved@example.test'")).isZero();
    }

    @Test
    void oneVisitorsLogoutDoesNotEndAnotherVisitorsSession() {
        String first = cookieValue(setCookie(demo("alice"), "__Host-refresh"));
        String second = cookieValue(setCookie(demo("alice"), "__Host-refresh"));
        var out = call(port, "POST", "/api/v1/auth/logout", "Origin", SITE, "Cookie", "__Host-refresh=" + first);
        assertThat(out.statusCode()).isEqualTo(204);
        assertThat(refresh(first).statusCode()).isEqualTo(401);
        var still = refresh(second);
        assertThat(still.statusCode()).isEqualTo(200);
        assertThat(me(LocalSupabase.JSON.readTree(still.body()).get("access_token").asString()).get("username").asString()).isEqualTo("alice");
    }
}
