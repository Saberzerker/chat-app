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

import com.chatapp.support.LocalSupabase;
import com.chatapp.support.Sandboxes;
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
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import tools.jackson.databind.JsonNode;

/**
 * Demo sandboxes against the real local Supabase, over real HTTP. A "Browser" here is a cookie jar with its own address
 * (X-Real-IP), so every test is its own visitor and the per-address limit never mixes tests up.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class DemoLoginTests {

    static final String SITE = "http://localhost:5173";
    static final SupabaseTestUsers users = new SupabaseTestUsers();

    @LocalServerPort
    int port;

    @Autowired
    DemoCleanup cleanup;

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

    @BeforeEach
    void start() {
        Sandboxes.deleteAll();
    }

    @AfterAll
    static void cleanUp() {
        users.deleteAll();
        Sandboxes.deleteAll();
    }

    /** One visitor's browser: a sandbox cookie and an address. */
    class Browser {
        final String ip = "10." + (int) (Math.random() * 250) + "." + (int) (Math.random() * 250) + "." + (int) (Math.random() * 250);
        String key;
        String refresh;

        /** Presses "log out", with both cookies. */
        HttpResponse<String> logout() {
            return post("/api/v1/auth/logout", null);
        }

        HttpResponse<String> post(String path, String body) {
            var h = new ArrayList<>(List.of("Origin", SITE, "X-Real-IP", ip, "X-Forwarded-For", "203.0.113.9"));
            if (key != null) {
                h.addAll(List.of("Cookie", "__Host-sandbox=" + key + (refresh == null ? "" : "; __Host-refresh=" + refresh)));
            }
            var r = callWithBody(port, "POST", path, body, h.toArray(String[]::new));
            String set = setCookie(r, "__Host-sandbox");
            if (set != null) {
                key = set.contains("Max-Age=0") ? null : cookieValue(set);
            }
            if (setCookie(r, "__Host-refresh") != null) {
                refresh = cookieValue(setCookie(r, "__Host-refresh"));
            }
            return r;
        }

        HttpResponse<String> demo(String name) {
            return post("/api/v1/auth/demo", "{\"username\":\"" + name + "\"}");
        }

        HttpResponse<String> join(String token, String name) {
            return post("/api/v1/auth/demo/join", "{\"token\":\"" + token + "\",\"username\":\"" + name + "\"}");
        }

        /** Logs in and returns the access token. */
        String token(String name) {
            return ok(demo(name)).get("access_token").asString();
        }

        /** A request with no cookie at all, from this address (what a browser without a sandbox sends). */
        HttpResponse<String> demoWithoutCookie(String name) {
            return callWithBody(port, "POST", "/api/v1/auth/demo", "{\"username\":\"" + name + "\"}", "Origin", SITE, "X-Real-IP", ip, "X-Forwarded-For", "203.0.113.9");
        }
    }

    static JsonNode ok(HttpResponse<String> r) {
        assertThat(r.statusCode()).as(r.body()).isEqualTo(200);
        return LocalSupabase.JSON.readTree(r.body());
    }

    JsonNode api(String method, String path, String token, String body) {
        var r = callWithBody(port, method, path, body, "Authorization", "Bearer " + token);
        return LocalSupabase.JSON.readTree(r.body().isEmpty() ? "null" : r.body());
    }

    int status(String method, String path, String token, String body) {
        return callWithBody(port, method, path, body, "Authorization", "Bearer " + token).statusCode();
    }

    JsonNode me(String token) {
        return api("GET", "/api/v1/me", token, null);
    }

    String id(String token) {
        return me(token).get("id").asString();
    }

    List<String> searchIds(String token, String q) {
        List<String> ids = new ArrayList<>();
        api("GET", "/api/v1/users?q=" + q, token, null).forEach(n -> ids.add(n.get("id").asString()));
        return ids;
    }

    HttpResponse<String> refresh(String cookie) {
        return call(port, "POST", "/api/v1/auth/refresh", "Origin", SITE, "Cookie", "__Host-refresh=" + cookie);
    }

    static UUID sandboxOf(String profile) {
        try (var c = LocalSupabase.db(); var ps = c.prepareStatement("select sandbox_id from public.profiles where id = ?::uuid")) {
            ps.setString(1, profile);
            try (var rs = ps.executeQuery()) {
                rs.next();
                return rs.getObject(1, UUID.class);
            }
        } catch (java.sql.SQLException e) {
            throw new IllegalStateException(e);
        }
    }

    static String sandboxPost(String chat) {
        return "{\"client_id\":\"" + UUID.randomUUID() + "\",\"content\":\"hello\"}";
    }

    // ---- the first visit ----

    @ParameterizedTest
    @ValueSource(strings = {"alice", "bob"})
    void aNewBrowserGetsItsOwnSandboxAndOnlyAHashOfItsKeyIsStored(String name) {
        var b = new Browser();
        var r = b.demo(name);
        JsonNode body = ok(r);
        assertThat(body.propertyNames()).containsExactlyInAnyOrder("access_token", "expires_in");
        assertThat(r.headers().firstValue("cache-control")).contains("no-store");
        String refreshCookie = setCookie(r, "__Host-refresh");
        assertThat(refreshCookie).contains("HttpOnly", "Secure", "SameSite=Strict", "Path=/", "Max-Age=604800").doesNotContain("Domain");
        String sandboxCookie = setCookie(r, "__Host-sandbox");
        assertThat(sandboxCookie).contains("HttpOnly", "Secure", "SameSite=Strict", "Path=/").doesNotContain("Domain");
        assertThat(r.body()).doesNotContain(cookieValue(sandboxCookie)).doesNotContain(cookieValue(refreshCookie));

        JsonNode profile = me(body.get("access_token").asString());
        assertThat(profile.get("display_name").asString()).isEqualTo(name.equals("alice") ? "Alice" : "Bob");
        assertThat(profile.get("demo").asBoolean()).isTrue();
        assertThat(profile.get("username").asString()).startsWith("sb-").isNotIn("alice", "bob");
        assertThat(Sandboxes.count()).isEqualTo(1);
        // Both accounts, profiles in the sandbox, marked in app_metadata, and the sample chat.
        assertThat(count("select count(*) from public.profiles where sandbox_id is not null and display_name in ('Alice', 'Bob')")).isEqualTo(2);
        assertThat(count("select count(distinct username) from public.profiles where sandbox_id is not null")).isEqualTo(2);
        assertThat(count("select count(*) from auth.users u join public.demo_sandboxes s on u.id in (s.alice_id, s.bob_id) "
                + "where u.raw_app_meta_data ->> 'demo_sandbox' = s.id::text")).isEqualTo(2);
        assertThat(count("select count(*) from public.messages m join public.profiles p on p.id = m.sender_id where p.sandbox_id is not null")).isEqualTo(10);
        // The database holds the key's hash only.
        assertThat(count("select count(*) from public.demo_sandbox_keys where key_hash = ?", b.key)).isZero();
        assertThat(count("select count(*) from public.demo_sandbox_keys where key_hash = encode(sha256(convert_to(?, 'UTF8')), 'hex')", b.key)).isEqualTo(1);
        // The session cookie works for refresh.
        assertThat(refresh(cookieValue(refreshCookie)).statusCode()).isEqualTo(200);
    }

    @Test
    void aSandboxHoldsAliceAndBobWhoCanReadAndWriteTheSampleChat() {
        var b = new Browser();
        String alice = b.token("alice");
        String bob = b.token("bob");
        JsonNode chats = api("GET", "/api/v1/conversations", alice, null);
        assertThat(chats).hasSize(2);
        String chat = chats.get(0).get("id").asString();
        assertThat(api("GET", "/api/v1/conversations/" + chat + "/messages", bob, null).get("messages")).hasSize(6);
        assertThat(status("POST", "/api/v1/conversations/" + chat + "/messages", alice, sandboxPost(chat))).isEqualTo(201);
        assertThat(api("GET", "/api/v1/conversations/" + chat + "/messages", bob, null).get("messages")).hasSize(7);
        assertThat(Sandboxes.count()).isEqualTo(1);
    }

    @Test
    void theSameBrowsersSecondWindowJoinsItsOwnBobAndNoNewSandboxIsMade() {
        var b = new Browser();
        String alice = b.token("alice");
        String firstKey = b.key;
        String bob = b.token("bob");
        assertThat(b.key).isEqualTo(firstKey);
        assertThat(sandboxOf(id(alice))).isEqualTo(sandboxOf(id(bob)));
        assertThat(me(bob).get("display_name").asString()).isEqualTo("Bob");
        assertThat(Sandboxes.count()).isEqualTo(1);
        assertThat(count("select count(*) from public.demo_sandbox_keys")).isEqualTo(1);
        assertThat(id(b.token("alice"))).isEqualTo(id(alice));
        // Bob finds Alice, and only her.
        assertThat(searchIds(bob, "")).containsExactly(id(alice));
    }

    @Test
    void aCookieNobodyKnowsStartsANewSandbox() {
        var b = new Browser();
        b.key = com.chatapp.sandbox.Sandboxes.randomSecret();
        String unknown = b.key;
        ok(b.demo("alice"));
        assertThat(b.key).isNotEqualTo(unknown).hasSize(43);
        assertThat(Sandboxes.count()).isEqualTo(1);
        // A cookie of a sandbox that has been deleted does the same.
        String old = b.key;
        Sandboxes.deleteAll();
        ok(b.demo("bob"));
        assertThat(b.key).isNotEqualTo(old);
        assertThat(Sandboxes.count()).isEqualTo(1);
        // Rubbish as a cookie too.
        b.key = "not-a-key";
        ok(b.demo("bob"));
        assertThat(Sandboxes.count()).isEqualTo(2);
    }

    // ---- the wall ----

    @Test
    void twoBrowsersGetTwoSandboxesThatCannotSeeOrReachEachOtherOrRealPeople() {
        var one = new Browser();
        var two = new Browser();
        String a1 = one.token("alice");
        String b1 = one.token("bob");
        String a2 = two.token("alice");
        String b2 = two.token("bob");
        var real = users.create("{}");
        var realToo = users.create("{}");
        String realId = id(real.token());
        String realTooId = id(realToo.token());
        List<String> s1 = List.of(id(a1), id(b1));
        List<String> s2 = List.of(id(a2), id(b2));
        assertThat(Sandboxes.count()).isEqualTo(2);
        assertThat(s1).doesNotContainAnyElementsOf(s2);

        // Finding people: each sees only their own partner.
        assertThat(searchIds(a1, "")).containsExactly(s1.get(1));
        assertThat(searchIds(b1, "")).containsExactly(s1.get(0));
        assertThat(searchIds(a2, "")).containsExactly(s2.get(1));
        assertThat(searchIds(a1, "Bob")).containsExactly(s1.get(1));
        for (String q : List.of("", "Alice", "Bob", "sb-", "a", "b")) {
            assertThat(searchIds(real.token(), q)).doesNotContainAnyElementsOf(s1).doesNotContainAnyElementsOf(s2);
        }
        for (String sandboxer : List.of(a1, b2)) {
            assertThat(searchIds(sandboxer, "")).doesNotContain(realId, realTooId);
        }

        // Starting a chat: every crossing is 404, both ways.
        String chatBody = "{\"type\":\"direct\",\"user_id\":\"%s\"}";
        for (Object[] c : new Object[][] {{a1, s2.get(0)}, {a1, s2.get(1)}, {b2, s1.get(0)}, {a1, realId}, {real.token(), s1.get(0)},
                {real.token(), s2.get(1)}, {a2, realTooId}, {realToo.token(), s2.get(0)}}) {
            assertThat(status("POST", "/api/v1/conversations", (String) c[0], chatBody.formatted(c[1]))).isEqualTo(404);
        }
        assertThat(status("POST", "/api/v1/conversations", real.token(), chatBody.formatted(realTooId))).isEqualTo(201);
        // One sandbox's chat is no business of the other's or a real person's.
        String chat = api("GET", "/api/v1/conversations", a1, null).get(0).get("id").asString();
        for (String outsider : List.of(a2, real.token())) {
            assertThat(status("GET", "/api/v1/conversations/" + chat, outsider, null)).isEqualTo(404);
            assertThat(status("GET", "/api/v1/conversations/" + chat + "/messages", outsider, null)).isEqualTo(404);
            assertThat(status("POST", "/api/v1/conversations/" + chat + "/messages", outsider, sandboxPost(chat))).isEqualTo(404);
        }
        assertThat(api("GET", "/api/v1/conversations", real.token(), null)).hasSize(1);
        assertThat(count("select count(*) from public.conversations where created_by in (?::uuid, ?::uuid)", realId, realTooId)).isEqualTo(1);
    }

    @Test
    void sandboxAccountsCannotEditTheirProfile() {
        var b = new Browser();
        String token = b.token("alice");
        assertThat(status("PATCH", "/api/v1/me", token, "{\"display_name\":\"Mallory\",\"bio\":\"x\"}")).isEqualTo(403);
        assertThat(count("select count(*) from public.profiles where display_name = 'Mallory'")).isZero();
        assertThat(status("GET", "/api/v1/me", token, null)).isEqualTo(200);
        var real = users.create("{}");
        assertThat(status("PATCH", "/api/v1/me", real.token(), "{\"display_name\":\"Fine\"}")).isEqualTo(200);
    }

    @Test
    void aRealPersonIsNotMarkedAsDemoWhateverTheirName() {
        var real = users.create("{}");
        SupabaseTestUsers.addGithubIdentity(real.id(), "sb-" + UUID.randomUUID().toString().substring(0, 8), "Alice");
        assertThat(me(real.token()).get("username").asString()).startsWith("sb-");
        assertThat(me(real.token()).get("demo").isBoolean()).isTrue();
        assertThat(me(real.token()).get("demo").asBoolean()).isFalse();
    }

    @ParameterizedTest
    @ValueSource(strings = {"alice", "bob"})
    void aGithubUserNamedAliceOrBobKeepsTheNameNowTheSharedAccountsAreGone(String login) {
        var real = users.create("{}");
        SupabaseTestUsers.addGithubIdentity(real.id(), login, "Real " + login);
        exec("delete from public.profiles where username = ?", login);
        assertThat(me(real.token()).get("username").asString()).isEqualTo(login);
        exec("delete from public.profiles where id = ?", real.id());
    }

    // ---- bad calls ----

    @ParameterizedTest
    @ValueSource(strings = {"carol", "ALICE", "Bob", " alice", "alice ", "", "alice\\u0000", "admin", "a11ce000-0000-4000-8000-000000000001", "..", "alice,bob"})
    void anyOtherNameIsRefusedAndCreatesNothing(String name) {
        var b = new Browser();
        var r = b.demo(name);
        assertThat(r.statusCode()).isEqualTo(400);
        assertThat(r.headers().map()).doesNotContainKey("set-cookie");
        assertThat(Sandboxes.count()).isZero();
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "{}", "[]", "\"alice\"", "alice", "{\"username\":null}", "{\"username\":7}", "{\"username\":[\"alice\"]}", "{\"username\":{\"a\":1}}", "{\"name\":\"alice\"}", "{"})
    void aBodyThatDoesNotNameAliceOrBobIsRefused(String body) {
        var b = new Browser();
        for (String path : List.of("/api/v1/auth/demo", "/api/v1/auth/demo/join")) {
            var r = b.post(path, body);
            assertThat(r.statusCode()).isEqualTo(400);
            assertThat(r.headers().map()).doesNotContainKey("set-cookie");
        }
        assertThat(Sandboxes.count()).isZero();
    }

    @Test
    void onlyOurWebsiteMayCallItAndNothingIsCreatedOtherwise() {
        for (String path : List.of("/api/v1/auth/demo", "/api/v1/auth/demo/join")) {
            String body = "{\"username\":\"alice\",\"token\":\"" + com.chatapp.sandbox.Sandboxes.randomSecret() + "\"}";
            for (var r : List.of(
                    callWithBody(port, "POST", path, body),
                    callWithBody(port, "POST", path, body, "Origin", "https://evil.example"),
                    callWithBody(port, "POST", path, body, "Origin", SITE + ".evil.example"),
                    callWithBody(port, "POST", path, body, "Origin", "null"))) {
                assertThat(r.statusCode()).isEqualTo(403);
                assertThat(r.headers().map()).doesNotContainKey("set-cookie");
            }
            assertThat(call(port, "GET", path, "Origin", SITE).statusCode()).isGreaterThanOrEqualTo(400);
        }
        assertThat(Sandboxes.count()).isZero();
    }

    // ---- many at once ----

    @Test
    void manyNewVisitorsAtOnceEachGetTheirOwnSandbox() throws Exception {
        var pool = Executors.newFixedThreadPool(8);
        try {
            List<Future<String>> all = new ArrayList<>();
            for (int i = 0; i < 8; i++) {
                String name = i % 2 == 0 ? "alice" : "bob";
                Callable<String> c = () -> new Browser().token(name);
                all.add(pool.submit(c));
            }
            var ids = new java.util.HashSet<String>();
            for (var f : all) {
                ids.add(id(f.get()));
            }
            assertThat(ids).hasSize(8);
        } finally {
            pool.shutdownNow();
        }
        assertThat(Sandboxes.count()).isEqualTo(8);
        assertThat(count("select count(*) from public.messages m join public.profiles p on p.id = m.sender_id where p.sandbox_id is not null")).isEqualTo(8 * 10);
    }

    @Test
    void windowsOpenedAtTheSameMomentInOneBrowserShareOneSandbox() throws Exception {
        var b = new Browser();
        b.token("alice"); // the browser has its cookie
        var pool = Executors.newFixedThreadPool(6);
        try {
            List<Future<String>> all = new ArrayList<>();
            for (int i = 0; i < 6; i++) {
                String name = i % 2 == 0 ? "alice" : "bob";
                Callable<String> c = () -> b.token(name);
                all.add(pool.submit(c));
            }
            for (var f : all) {
                assertThat(me(f.get()).get("display_name").asString()).isIn("Alice", "Bob");
            }
        } finally {
            pool.shutdownNow();
        }
        assertThat(Sandboxes.count()).isEqualTo(1);
    }

    // ---- visitors using their own account through Supabase's API ----

    @Test
    void whatVisitorsDoWithTheirTokenNeverBreaksDemoLoginOrSignsAnyoneInAsSomeoneElse() {
        var b = new Browser();
        String token = b.token("alice");
        String otherCookie = cookieValue(setCookie(b.demo("alice"), "__Host-refresh"));
        LocalSupabase.request("PUT", "/auth/v1/user", PUBLISHABLE_KEY, token, "{\"email\":\"hijack@example.test\"}");
        LocalSupabase.request("PUT", "/auth/v1/user", PUBLISHABLE_KEY, token, "{\"password\":\"Sup3rsecret-pw-1\"}");
        LocalSupabase.request("PUT", "/auth/v1/user", PUBLISHABLE_KEY, token, "{\"data\":{\"username\":\"bob\",\"user_name\":\"bob\",\"full_name\":\"Evil\"}}");
        LocalSupabase.request("POST", "/auth/v1/logout?scope=global", PUBLISHABLE_KEY, token, null);
        for (var name : List.of("alice", "bob", "alice")) {
            assertThat(me(b.token(name)).get("display_name").asString()).isEqualTo(name.equals("alice") ? "Alice" : "Bob");
        }
        // Known limit: a global logout also ended the other window's session; the visitor presses the button again.
        assertThat(refresh(otherCookie).statusCode()).isEqualTo(401);
        assertThat(count("select count(*) from auth.users where email like '%@demo.chat-app.invalid'")).isEqualTo(2);
    }

    @Test
    void anEmailThatMovedAwayFromTheAccountIsPutBackAndNoSecondAccountIsLeft() {
        var b = new Browser();
        String alice = id(b.token("alice"));
        exec("update auth.users set email = 'moved@example.test' where id = ?::uuid", alice);
        assertThat(id(b.token("alice"))).isEqualTo(alice);
        assertThat(count("select count(*) from auth.users where email like '%@demo.chat-app.invalid'")).isEqualTo(2);
        assertThat(count("select count(*) from auth.users where email = 'moved@example.test'")).isZero();
    }

    @Test
    void logoutEndsOnlyTheVisitorsSessionAndLeavesTheSandbox() {
        var b = new Browser();
        String first = cookieValue(setCookie(b.demo("alice"), "__Host-refresh"));
        String second = cookieValue(setCookie(b.demo("alice"), "__Host-refresh"));
        var out = call(port, "POST", "/api/v1/auth/logout", "Origin", SITE, "Cookie", "__Host-refresh=" + first);
        assertThat(out.statusCode()).isEqualTo(204);
        assertThat(refresh(first).statusCode()).isEqualTo(401);
        assertThat(refresh(second).statusCode()).isEqualTo(200);
        assertThat(Sandboxes.count()).isEqualTo(1);
        assertThat(count("select count(*) from public.messages")).isEqualTo(10);
        ok(b.demo("alice")); // the browser still has its sandbox
        assertThat(Sandboxes.count()).isEqualTo(1);
    }

    // ---- limits ----

    /** As if the address of the only sandbox made so far had made n more in the last hour. */
    static void alsoMade(int n) {
        exec("insert into public.demo_sandbox_starts (sandbox_id, ip_hash) select gen_random_uuid(), ip_hash from public.demo_sandbox_starts, generate_series(1, ?)", n);
    }

    @Test
    void loggingOutDoesNotGiveTheAddressAFreshAllowance() {
        var b = new Browser();
        ok(b.demo("alice"));
        assertThat(b.logout().statusCode()).isEqualTo(204);
        waitForSandboxes(0);
        alsoMade(19);
        assertThat(b.demo("alice").statusCode()).isEqualTo(429);
    }

    /** As if n sandboxes had been made, by n other addresses, this many minutes ago (they survive logout). */
    static void othersMade(int n, int minutesAgo) {
        exec("insert into public.demo_sandbox_starts (sandbox_id, ip_hash, created_at) select gen_random_uuid(), md5(random()::text), now() - make_interval(mins => ?) from generate_series(1, ?)", minutesAgo, n);
    }

    @Test
    void allAddressesTogetherMayMakeThirtySandboxesAMinuteThen429() {
        othersMade(29, 0);
        ok(new Browser().demo("alice")); // the thirtieth
        var r = new Browser().demo("alice");
        assertThat(r.statusCode()).isEqualTo(429);
        assertThat(Long.parseLong(r.headers().firstValue("retry-after").orElseThrow())).isBetween(1L, 60L);
        assertThat(Sandboxes.count()).isEqualTo(1);
    }

    @Test
    void allAddressesTogetherMayMakeThreeHundredSandboxesAnHourThen429() {
        othersMade(299, 5);
        ok(new Browser().demo("alice"));
        var r = new Browser().demo("alice");
        assertThat(r.statusCode()).isEqualTo(429);
        assertThat(Long.parseLong(r.headers().firstValue("retry-after").orElseThrow())).isBetween(1L, 3600L);
    }

    @Test
    void withoutXRealIpTheFirstForwardedAddressCounts() {
        String[] h = {"Origin", SITE, "X-Forwarded-For", "198.51.100.7, 203.0.113.9"};
        assertThat(callWithBody(port, "POST", "/api/v1/auth/demo", "{\"username\":\"alice\"}", h).statusCode()).isEqualTo(200);
        alsoMade(19);
        assertThat(callWithBody(port, "POST", "/api/v1/auth/demo", "{\"username\":\"alice\"}", h).statusCode()).isEqualTo(429);
        assertThat(callWithBody(port, "POST", "/api/v1/auth/demo", "{\"username\":\"alice\"}", "Origin", SITE, "X-Forwarded-For", "198.51.100.8, 203.0.113.9").statusCode()).isEqualTo(200);
    }

    @Test
    void anAddressMayMakeTwentySandboxesAnHourThenGets429AndKeepsUsingItsOwn() {
        var b = new Browser();
        ok(b.demo("alice"));
        String ownKey = b.key;
        alsoMade(18);
        assertThat(b.demoWithoutCookie("bob").statusCode()).as("the twentieth").isEqualTo(200);
        var oneMore = b.demoWithoutCookie("bob");
        assertThat(oneMore.statusCode()).isEqualTo(429);
        assertThat(Long.parseLong(oneMore.headers().firstValue("retry-after").orElseThrow())).isBetween(1L, 3600L);
        assertThat(oneMore.headers().map()).doesNotContainKey("set-cookie");
        assertThat(Sandboxes.count()).isEqualTo(2);
        // The limit is for making sandboxes: a browser that has one still logs in, and another visitor is fine, although
        // both share an X-Forwarded-For (on the live site that is the website's host, the same for everyone).
        b.key = ownKey;
        ok(b.demo("bob"));
        ok(new Browser().demo("alice"));
        // Only a keyed hash of the address is kept.
        assertThat(count("select count(*) from public.demo_sandbox_starts where ip_hash like '%' || ? || '%'", b.ip)).isZero();
    }

    @Test
    void aRushFromOneAddressStillCannotGoPastTheLimit() throws Exception {
        var visitor = new Browser();
        ok(visitor.demo("alice"));
        alsoMade(14);
        var pool = Executors.newFixedThreadPool(8);
        try {
            List<Future<Integer>> all = new ArrayList<>();
            for (int i = 0; i < 8; i++) {
                Callable<Integer> c = () -> visitor.demoWithoutCookie("alice").statusCode();
                all.add(pool.submit(c));
            }
            int made = 0;
            int refused = 0;
            for (var f : all) {
                int s = f.get();
                made += s == 200 ? 1 : 0;
                refused += s == 429 ? 1 : 0;
            }
            assertThat(made).isEqualTo(5);
            assertThat(refused).isEqualTo(3);
        } finally {
            pool.shutdownNow();
        }
        assertThat(Sandboxes.count()).isEqualTo(1 + 5);
    }

    @Test
    void whenTheServerHoldsTheMostSandboxesItAllowsNewOnesGet503ButOwnersStillLogIn() {
        var b = new Browser();
        ok(b.demo("alice"));
        exec("insert into public.demo_sandboxes (alice_id, bob_id) select gen_random_uuid(), gen_random_uuid() from generate_series(1, 499)");
        var r = new Browser().demo("alice");
        assertThat(r.statusCode()).isEqualTo(503);
        assertThat(r.headers().firstValue("retry-after")).isPresent();
        assertThat(r.headers().map()).doesNotContainKey("set-cookie");
        ok(b.demo("bob"));
        exec("delete from public.demo_sandboxes s where not exists (select 1 from public.demo_sandbox_keys k where k.sandbox_id = s.id)");
        ok(new Browser().demo("alice"));
    }

    // ---- share links ----

    @Test
    void aShareLinkLetsAnotherBrowserIntoTheSameSandboxAndEndsWithIt() {
        var one = new Browser();
        String alice = one.token("alice");
        var shared = api("POST", "/api/v1/demo/share", alice, null);
        String token = shared.get("token").asString();
        assertThat(token).hasSize(43);
        assertThat(shared.get("url").asString()).isEqualTo(SITE + "/#join=" + token);
        assertThat(count("select count(*) from public.demo_sandboxes where share_token_hash = ?", token)).isZero();
        assertThat(count("select count(*) from public.demo_sandboxes where share_token_hash = encode(sha256(convert_to(?, 'UTF8')), 'hex')", token)).isEqualTo(1);

        var two = new Browser();
        var joined = two.join(token, "bob");
        String bob = ok(joined).get("access_token").asString();
        assertThat(setCookie(joined, "__Host-sandbox")).contains("HttpOnly", "Secure", "SameSite=Strict");
        assertThat(setCookie(joined, "__Host-refresh")).isNotNull();
        assertThat(sandboxOf(id(bob))).isEqualTo(sandboxOf(id(alice)));
        assertThat(me(bob).get("display_name").asString()).isEqualTo("Bob");
        assertThat(two.key).isNotEqualTo(one.key);
        assertThat(Sandboxes.count()).isEqualTo(1);
        // The second browser now has its own key: a later visit needs no link.
        assertThat(id(two.token("alice"))).isEqualTo(id(alice));
        // Both chat in the same sample chat.
        String chat = api("GET", "/api/v1/conversations", alice, null).get(0).get("id").asString();
        assertThat(status("POST", "/api/v1/conversations/" + chat + "/messages", alice, sandboxPost(chat))).isEqualTo(201);
        assertThat(api("GET", "/api/v1/conversations/" + chat + "/messages", bob, null).get("messages")).hasSize(7);
        // A browser that already has a key for this sandbox keeps it.
        String keep = two.key;
        ok(two.join(token, "alice"));
        assertThat(two.key).isEqualTo(keep);
        assertThat(count("select count(*) from public.demo_sandbox_keys")).isEqualTo(2);

        // A wrong or malformed link: nothing happens.
        var stranger = new Browser();
        assertThat(stranger.join(com.chatapp.sandbox.Sandboxes.randomSecret(), "bob").statusCode()).isEqualTo(404);
        assertThat(stranger.join("short", "bob").statusCode()).isEqualTo(400);
        assertThat(stranger.join(token, "carol").statusCode()).isEqualTo(400);
        assertThat(stranger.key).isNull();

        // Sharing again replaces the link.
        String newToken = api("POST", "/api/v1/demo/share", alice, null).get("token").asString();
        assertThat(newToken).isNotEqualTo(token);
        assertThat(stranger.join(token, "bob").statusCode()).isEqualTo(404);
        ok(stranger.join(newToken, "bob"));

        // When the sandbox ends, the link stops working.
        exec("update public.demo_sandboxes set last_used_at = now() - interval '30 hours'");
        exec("update public.messages set created_at = now() - interval '30 hours'");
        cleanup.deleteExpired();
        assertThat(Sandboxes.count()).isZero();
        assertThat(new Browser().join(newToken, "alice").statusCode()).isEqualTo(404);
    }

    @Test
    void onlySandboxAccountsMayShareAndOnlyWithALogin() {
        var real = users.create("{}");
        assertThat(status("POST", "/api/v1/demo/share", real.token(), null)).isEqualTo(403);
        assertThat(callWithBody(port, "POST", "/api/v1/demo/share", null).statusCode()).isEqualTo(401);
        assertThat(count("select count(*) from public.demo_sandboxes where share_token_hash is not null")).isZero();
    }

    // ---- logging out ends the demo ----

    /** Accounts are deleted in the background, so logout stays quick. */
    static void waitForSandboxes(int n) {
        for (int i = 0; i < 100 && Sandboxes.count() != n; i++) {
            try {
                Thread.sleep(100);
            } catch (InterruptedException e) {
                throw new IllegalStateException(e);
            }
        }
        assertThat(Sandboxes.count()).isEqualTo(n);
    }

    @Test
    void afterLoggingOutTryAsAliceGivesADifferentCleanSandboxAndTheOldOneIsGone() {
        var b = new Browser();
        String token = b.token("alice");
        String oldId = id(token);
        String oldKey = b.key;
        String chat = api("GET", "/api/v1/conversations", token, null).get(0).get("id").asString();
        assertThat(status("POST", "/api/v1/conversations/" + chat + "/messages", token, sandboxPost(chat))).isEqualTo(201);
        String link = api("POST", "/api/v1/demo/share", token, null).get("token").asString();

        var out = b.logout();
        assertThat(out.statusCode()).isEqualTo(204);
        assertThat(setCookie(out, "__Host-sandbox")).contains("Max-Age=0", "HttpOnly", "Secure", "SameSite=Strict", "Path=/");
        assertThat(setCookie(out, "__Host-refresh")).contains("Max-Age=0");
        // The link dies at once, and the still-unexpired token can neither revive it nor become a real person.
        assertThat(new Browser().join(link, "bob").statusCode()).isEqualTo(404);
        assertThat(status("POST", "/api/v1/demo/share", token, null)).isIn(401, 403);
        waitForSandboxes(0);
        assertThat(count("select count(*) from auth.users where email like '%@demo.chat-app.invalid'")).isZero();
        assertThat(count("select count(*) from public.conversations where id = ?::uuid", chat)).isZero();
        assertThat(status("GET", "/api/v1/me", token, null)).isEqualTo(401);

        // Even a copy of the old cookie leads nowhere.
        b.key = oldKey;
        String fresh = b.token("alice");
        assertThat(b.key).isNotEqualTo(oldKey);
        assertThat(id(fresh)).isNotEqualTo(oldId);
        String newChat = api("GET", "/api/v1/conversations", fresh, null).get(0).get("id").asString();
        assertThat(api("GET", "/api/v1/conversations/" + newChat + "/messages", fresh, null).get("messages")).hasSize(6);
    }

    @Test
    void aFriendWhoJoinedKeepsTheSandboxAndTheLinkUntilTheLastOneLogsOut() {
        var one = new Browser();
        String alice = one.token("alice");
        String link = api("POST", "/api/v1/demo/share", alice, null).get("token").asString();
        var friend = new Browser();
        String bob = ok(friend.join(link, "bob")).get("access_token").asString();

        assertThat(one.logout().statusCode()).isEqualTo(204);
        cleanup.deleteExpired();
        assertThat(id(friend.token("bob"))).isEqualTo(id(bob));
        assertThat(api("GET", "/api/v1/conversations", bob, null)).hasSize(2);
        // The one who logged out starts clean.
        assertThat(id(one.token("alice"))).isNotEqualTo(id(alice));
        assertThat(Sandboxes.count()).isEqualTo(2);
        // The link still works for the friend's sandbox ...
        var third = new Browser();
        ok(third.join(link, "alice"));
        assertThat(third.logout().statusCode()).isEqualTo(204);
        // ... until the last key is gone.
        assertThat(friend.logout().statusCode()).isEqualTo(204);
        assertThat(new Browser().join(link, "alice").statusCode()).isEqualTo(404);
        waitForSandboxes(1);
    }

    @Test
    void anotherWebsiteCannotEndTheDemo() {
        var b = new Browser();
        b.token("alice");
        var r = call(port, "POST", "/api/v1/auth/logout", "Origin", "https://evil.example", "Cookie", "__Host-sandbox=" + b.key);
        assertThat(r.statusCode()).isEqualTo(403);
        assertThat(count("select count(*) from public.demo_sandbox_keys")).isEqualTo(1);
    }

    @Test
    void aSandboxAccountWithoutItsProfileNeverBecomesARealPerson() {
        var b = new Browser();
        String token = b.token("alice");
        String alice = id(token);
        exec("delete from public.conversations where created_by = ?::uuid", alice);
        exec("delete from public.profiles where id = ?::uuid", alice);
        var real = users.create("{}");
        String realId = id(real.token());
        assertThat(status("GET", "/api/v1/me", token, null)).isEqualTo(401);
        assertThat(status("PATCH", "/api/v1/me", token, "{\"bio\":\"x\"}")).isEqualTo(401);
        assertThat(status("GET", "/api/v1/users?q=", token, null)).isEqualTo(401);
        assertThat(status("POST", "/api/v1/conversations", token, "{\"type\":\"direct\",\"user_id\":\"" + realId + "\"}")).isEqualTo(401);
        assertThat(count("select count(*) from public.profiles where id = ?::uuid", alice)).isZero();
    }

    // ---- cleanup ----

    @Test
    void anIdleSandboxIsDeletedWithEverythingInItAndNobodyElseIs() {
        var idle = new Browser();
        var busy = new Browser();
        var fresh = new Browser();
        String idleAlice = idle.token("alice");
        idle.token("bob");
        String idleId = id(idleAlice);
        UUID idleSandbox = sandboxOf(idleId);
        String chat = api("GET", "/api/v1/conversations", idleAlice, null).get(0).get("id").asString();
        status("POST", "/api/v1/conversations/" + chat + "/messages", idleAlice, sandboxPost(chat));
        String busyAlice = busy.token("alice");
        fresh.token("bob");
        var real = users.create("{}");
        var realToo = users.create("{}");
        status("POST", "/api/v1/conversations", real.token(), "{\"type\":\"direct\",\"user_id\":\"" + id(realToo.token()) + "\"}");
        String idleKey = idle.key;

        // idle: no login and no message for 30 hours. busy: no login either, but a message an hour ago.
        exec("update public.demo_sandboxes set last_used_at = now() - interval '30 hours' where id in (?, ?)", idleSandbox, sandboxOf(id(busyAlice)));
        exec("update public.messages set created_at = now() - interval '30 hours' where conversation_id in (select conversation_id from public.conversation_members where user_id = ?::uuid)", idleId);
        cleanup.deleteExpired();

        assertThat(count("select count(*) from public.demo_sandboxes where id = ?", idleSandbox)).isZero();
        assertThat(count("select count(*) from public.profiles where sandbox_id = ?", idleSandbox)).isZero();
        assertThat(count("select count(*) from auth.users where id = ?::uuid", idleId)).isZero();
        assertThat(count("select count(*) from public.conversations where id = ?::uuid", chat)).isZero();
        assertThat(count("select count(*) from public.messages where conversation_id = ?::uuid", chat)).isZero();
        assertThat(count("select count(*) from public.demo_sandbox_keys where sandbox_id = ?", idleSandbox)).isZero();
        // The others stay: the busy one, the fresh one, and the real people's chat.
        assertThat(Sandboxes.count()).isEqualTo(2);
        assertThat(count("select count(*) from auth.users where email like '%@demo.chat-app.invalid'")).isEqualTo(4);
        assertThat(api("GET", "/api/v1/conversations", real.token(), null)).hasSize(1);
        // The old browser's cookie is now just an unknown key: it gets a new sandbox.
        idle.key = idleKey;
        ok(idle.demo("alice"));
        assertThat(idle.key).isNotEqualTo(idleKey);
        assertThat(Sandboxes.count()).isEqualTo(3);
    }

    @Test
    void useKeepsASandboxAlive() {
        var b = new Browser();
        b.token("alice");
        exec("update public.demo_sandboxes set last_used_at = now() - interval '30 hours'");
        exec("update public.messages set created_at = now() - interval '30 hours'");
        b.token("bob"); // a login today
        cleanup.deleteExpired();
        assertThat(Sandboxes.count()).isEqualTo(1);
    }
}
