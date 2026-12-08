package com.chatapp.auth;

import static com.chatapp.support.AuthHttp.call;
import static com.chatapp.support.AuthHttp.cookieValue;
import static com.chatapp.support.AuthHttp.query;
import static com.chatapp.support.AuthHttp.setCookie;
import static org.assertj.core.api.Assertions.assertThat;

import com.chatapp.support.FakeSupabase;
import com.chatapp.support.FakeSupabase.Reply;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/**
 * Login start and callback, and every refresh/logout answer for Supabase misbehaving, over real HTTP against a
 * stand-in for Supabase (GitHub and Google cannot run locally). Real-Supabase cases are in SessionWithRealSupabaseTests.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class LoginFlowTests {

    static final FakeSupabase fake = new FakeSupabase();
    static final String SITE = "http://localhost:5173";
    static final String FAILED = SITE + "/?login=failed";
    static final String KEY = "sb_publishable_fake";

    @LocalServerPort
    int port;

    @DynamicPropertySource
    static void props(DynamicPropertyRegistry r) {
        r.add("app.supabase-url", fake::url);
        r.add("app.site-url", () -> SITE);
        r.add("app.supabase-publishable-key", () -> KEY);
        r.add("app.supabase-timeout-seconds", () -> 1);
        r.add("spring.datasource.url", () -> "jdbc:postgresql://127.0.0.1:1/none");
        r.add("spring.datasource.username", () -> "nobody");
        r.add("spring.datasource.password", () -> "nothing");
    }

    @BeforeEach
    void resetFake() {
        fake.reset();
    }

    @AfterAll
    static void stopFake() {
        fake.close();
    }

    // ---- start ----

    @Test
    void startSendsTheBrowserToSupabaseWithPkceAndNoExtraPermissions() throws Exception {
        for (String provider : List.of("github", "google")) {
            // Forged forwarding headers must not change any address we hand out.
            var r = call(port, "GET", "/api/v1/auth/login/" + provider + "?scopes=repo&redirect_to=https://evil.example&provider=x&query_params=a=b",
                    "X-Forwarded-Host", "evil.example", "X-Forwarded-Proto", "https", "X-Forwarded-Port", "1", "Forwarded", "host=evil.example");
            assertThat(r.statusCode()).isEqualTo(302);
            String loc = r.headers().firstValue("location").orElseThrow();
            assertThat(loc).startsWith(fake.url() + "/auth/v1/authorize?");
            Map<String, String> q = query(loc);
            assertThat(q.keySet()).containsExactlyInAnyOrder("provider", "redirect_to", "code_challenge", "code_challenge_method");
            assertThat(q).containsEntry("provider", provider).containsEntry("code_challenge_method", "s256")
                    .containsEntry("redirect_to", SITE + "/api/v1/auth/callback");
            String cookie = setCookie(r, "__Host-login");
            String verifier = cookieValue(cookie).split("\\.")[0];
            assertThat(verifier).hasSize(43);
            assertThat(q.get("code_challenge")).isEqualTo(challenge(verifier));
            assertThat(cookie).contains("Path=/", "Max-Age=600", "Secure", "HttpOnly", "SameSite=Lax").doesNotContain("Domain");
            assertThat(r.headers().firstValue("cache-control").orElse("")).contains("no-store");
        }
    }

    @Test
    void onlyGithubAndGoogleAreAccepted() {
        for (String p : List.of("gitlab", "GITHUB", "github%2f", "facebook", "..", "github.evil")) {
            var r = call(port, "GET", "/api/v1/auth/login/" + p);
            assertThat(r.statusCode()).as(p).isNotEqualTo(302).isGreaterThanOrEqualTo(400);
            assertThat(r.headers().map()).as(p).doesNotContainKey("set-cookie").doesNotContainKey("location");
        }
    }

    // ---- callback ----

    @Test
    void successSetsTheStrictCookieAndOpensTheWebsiteWithNoTokenInAnyAddress() throws Exception {
        fake.answerWith(Reply.ok("ACCESS.JWT.VALUE", "refreshtok123"));
        var start = call(port, "GET", "/api/v1/auth/login/github");
        String loginCookie = cookieValue(setCookie(start, "__Host-login"));
        var r = call(port, "GET", "/api/v1/auth/callback?code=the-code", "Cookie", "__Host-login=" + loginCookie);
        assertThat(r.statusCode()).isEqualTo(302);
        assertThat(r.headers().firstValue("location")).contains(SITE + "/");
        assertThat(r.body()).isEmpty();
        assertThat(r.headers().map().toString()).doesNotContain("ACCESS.JWT.VALUE");
        assertThat(r.headers().firstValue("location").orElseThrow()).doesNotContain("refreshtok123").doesNotContain("code");
        assertThat(setCookie(r, "__Host-refresh")).isEqualTo("__Host-refresh=refreshtok123; Path=/; Max-Age=604800; Expires="
                + expires(setCookie(r, "__Host-refresh")) + "; Secure; HttpOnly; SameSite=Strict");
        assertThat(setCookie(r, "__Host-login")).contains("Max-Age=0");
        assertThat(r.headers().firstValue("cache-control").orElse("")).contains("no-store");
        // The exchange used our publishable key, the code, and the secret that matches the challenge from the start.
        var sent = fake.requests.get(0);
        assertThat(sent.pathAndQuery()).isEqualTo("/auth/v1/token?grant_type=pkce");
        assertThat(sent.apikey()).isEqualTo(KEY);
        var body = com.chatapp.support.LocalSupabase.JSON.readTree(sent.body());
        assertThat(body.get("auth_code").asString()).isEqualTo("the-code");
        assertThat(challenge(body.get("code_verifier").asString())).isEqualTo(query(start.headers().firstValue("location").orElseThrow()).get("code_challenge"));
    }

    @Test
    void theRequestedPageIsKeptOnlyWhenItIsAPathOnOurSite() {
        fake.answerWith(Reply.ok("a.b.c", "rt1"));
        Map<String, String> wanted = new java.util.LinkedHashMap<>();
        wanted.put("/chat/42?tab=1#top", "/chat/42?tab=1#top");
        wanted.put("/", "/");
        String bs = String.valueOf((char) 92);
        for (String bad : List.of("//evil.example", "/" + bs + "evil.example", "https://evil.example", "/%2fevil.example", "/%5cevil.example",
                "/%0d%0aSet-Cookie:x=1", "/a\r\nb", "evil.example", "/" + "a".repeat(600), "/a\u0000b", "/\t/evil.example")) {
            wanted.put(bad, "/");
        }
        wanted.forEach((ask, expected) -> {
            var start = call(port, "GET", "/api/v1/auth/login/google?return_to=" + java.net.URLEncoder.encode(ask, StandardCharsets.UTF_8));
            assertThat(start.statusCode()).isEqualTo(302);
            var r = call(port, "GET", "/api/v1/auth/callback?code=c", "Cookie", "__Host-login=" + cookieValue(setCookie(start, "__Host-login")));
            assertThat(r.headers().firstValue("location").orElseThrow()).as(ask).isEqualTo(SITE + expected);
        });
    }

    @Test
    void aTamperedLoginCookieCannotAimTheRedirectAnywhere() {
        fake.answerWith(Reply.ok("a.b.c", "rt1"));
        String verifier = "A".repeat(43);
        for (String evil : List.of("//evil.example", "https://evil.example/", "/%2f/x")) {
            String cookie = verifier + "." + Base64.getUrlEncoder().withoutPadding().encodeToString(evil.getBytes(StandardCharsets.UTF_8));
            var r = call(port, "GET", "/api/v1/auth/callback?code=c", "Cookie", "__Host-login=" + cookie);
            assertThat(r.headers().firstValue("location").orElseThrow()).isEqualTo(SITE + "/");
        }
    }

    @Test
    void everyFailureGoesToTheWebsiteWithTheSameMarkerAndNothingFromTheRequest() {
        var start = call(port, "GET", "/api/v1/auth/login/github");
        String cookie = "__Host-login=" + cookieValue(setCookie(start, "__Host-login"));
        fake.answerWith(Reply.error(400, "flow_state_not_found"));

        List<String[]> cases = List.of(
                new String[] {"/api/v1/auth/callback?code=c", ""},                                                  // no cookie at all
                new String[] {"/api/v1/auth/callback", cookie},                                                     // no code
                new String[] {"/api/v1/auth/callback?code=", cookie},
                new String[] {"/api/v1/auth/callback?error=access_denied&error_description=EVIL-TEXT-%3Cscript%3E", cookie}, // Cancel
                new String[] {"/api/v1/auth/callback?error=server_error&error_code=EVIL&code=c", cookie},
                new String[] {"/api/v1/auth/callback?code=" + "x".repeat(600), cookie},
                new String[] {"/api/v1/auth/callback?code=c", cookie},                                              // Supabase refuses the code
                new String[] {"/api/v1/auth/callback?code=c", "__Host-login=garbage"},
                new String[] {"/api/v1/auth/callback?code=c&state=EVIL-TEXT", "__Host-login=" + "A".repeat(43) + ".!!!"});
        for (String[] c : cases) {
            var r = c[1].isEmpty() ? call(port, "GET", c[0]) : call(port, "GET", c[0], "Cookie", c[1]);
            assertThat(r.statusCode()).as(c[0]).isEqualTo(302);
            assertThat(r.headers().firstValue("location")).as(c[0]).contains(FAILED);
            assertThat(setCookie(r, "__Host-refresh")).as(c[0]).isNull();
            assertThat(setCookie(r, "__Host-login")).as(c[0]).contains("Max-Age=0");
            assertThat(r.headers().map().toString()).doesNotContain("EVIL");
            assertThat(r.headers().firstValue("cache-control").orElse("")).contains("no-store");
        }
        // The calls that never had a chance of working did not even reach Supabase.
        assertThat(fake.requests).hasSize(1);
    }

    @Test
    void supabaseBeingSlowBrokenOrOddFailsTheLoginTheSameWay() {
        var start = call(port, "GET", "/api/v1/auth/login/github");
        String cookie = "__Host-login=" + cookieValue(setCookie(start, "__Host-login"));
        List<Reply> replies = List.of(Reply.slow(3000), Reply.error(500, "unexpected_failure"), Reply.error(429, "over_request_rate_limit"),
                new Reply(200, "not json", 0), new Reply(200, "{\"access_token\":\"a\"}", 0),
                new Reply(200, "{\"access_token\":\"a\",\"refresh_token\":\"bad;value\",\"expires_in\":3600}", 0));
        for (Reply reply : replies) {
            fake.answerWith(reply);
            var r = call(port, "GET", "/api/v1/auth/callback?code=c", "Cookie", cookie);
            assertThat(r.headers().firstValue("location")).as(reply.json()).contains(FAILED);
            assertThat(setCookie(r, "__Host-refresh")).isNull();
        }
    }

    @Test
    void twoLoginsInTwoTabsBothFinish() {
        fake.answerWith(Reply.ok("a.b.c", "rt1"));
        var tab1 = call(port, "GET", "/api/v1/auth/login/github?return_to=/one");
        String cookie1 = cookieValue(setCookie(tab1, "__Host-login"));
        // Tab 2 starts while tab 1's cookie is in the browser: it reuses the secret instead of replacing it.
        var tab2 = call(port, "GET", "/api/v1/auth/login/google?return_to=/two", "Cookie", "__Host-login=" + cookie1);
        String cookie2 = cookieValue(setCookie(tab2, "__Host-login"));
        assertThat(cookie2.split("\\.")[0]).isEqualTo(cookie1.split("\\.")[0]);
        assertThat(query(tab2.headers().firstValue("location").orElseThrow()).get("code_challenge"))
                .isEqualTo(query(tab1.headers().firstValue("location").orElseThrow()).get("code_challenge"));
        // Whichever comes back first works; the browser's cookie is then used up.
        var back2 = call(port, "GET", "/api/v1/auth/callback?code=c2", "Cookie", "__Host-login=" + cookie2);
        assertThat(back2.headers().firstValue("location")).contains(SITE + "/two");
        var back1 = call(port, "GET", "/api/v1/auth/callback?code=c1");
        assertThat(back1.headers().firstValue("location")).contains(FAILED); // the website then finds the cookie from tab 2 and carries on
    }

    // ---- refresh and logout: who may call, and what each Supabase answer means ----

    @Test
    void refreshAndLogoutOnlyAcceptOurOwnSiteAsOrigin() {
        fake.answerWith(r -> r.pathAndQuery().contains("logout") ? new Reply(204, "", 0) : Reply.ok("a.b.c", "rt2"));
        for (String path : List.of("/api/v1/auth/refresh", "/api/v1/auth/logout")) {
            var none = call(port, "POST", path, "Cookie", "__Host-refresh=rt1");
            assertThat(none.statusCode()).as(path + " without Origin").isEqualTo(403);
            for (String origin : List.of("https://evil.example", "null", "http://localhost:5174", "http://localhost:5173/", "https://localhost:5173",
                    "http://localhost:5173.evil.example", "")) {
                var r = call(port, "POST", path, "Cookie", "__Host-refresh=rt1", "Origin", origin);
                assertThat(r.statusCode()).as(path + " " + origin).isEqualTo(403);
                assertThat(r.headers().map()).doesNotContainKey("set-cookie");
            }
        }
        assertThat(fake.requests).isEmpty();
        assertThat(call(port, "POST", "/api/v1/auth/refresh", "Cookie", "__Host-refresh=rt1", "Origin", SITE).statusCode()).isEqualTo(200);
        assertThat(call(port, "POST", "/api/v1/auth/logout", "Cookie", "__Host-refresh=rt1", "Origin", SITE).statusCode()).isEqualTo(204);
    }

    @Test
    void refreshGivesOnlyTheAccessTokenAndItsLifetimeAndRenewsTheCookie() throws Exception {
        fake.answerWith(Reply.ok("a.b.c", "rt2"));
        var r = call(port, "POST", "/api/v1/auth/refresh", "Cookie", "__Host-refresh=rt1", "Origin", SITE);
        assertThat(r.statusCode()).isEqualTo(200);
        var json = com.chatapp.support.LocalSupabase.JSON.readTree(r.body());
        assertThat(json.propertyNames()).containsExactlyInAnyOrder("access_token", "expires_in");
        assertThat(json.get("access_token").asString()).isEqualTo("a.b.c");
        assertThat(json.get("expires_in").asInt()).isEqualTo(3600);
        assertThat(r.body()).doesNotContain("rt1").doesNotContain("rt2");
        String c = setCookie(r, "__Host-refresh");
        assertThat(c).startsWith("__Host-refresh=rt2;").contains("Path=/", "Max-Age=604800", "Secure", "HttpOnly", "SameSite=Strict").doesNotContain("Domain");
        assertThat(r.headers().firstValue("cache-control").orElse("")).contains("no-store");
        assertThat(fake.requests.get(0).body()).contains("rt1");
        assertThat(fake.requests.get(0).pathAndQuery()).isEqualTo("/auth/v1/token?grant_type=refresh_token");
    }

    @Test
    void onlyADefiniteSessionOverAnswerLogsSomeoneOut() {
        for (String code : List.of("refresh_token_not_found", "refresh_token_already_used", "session_not_found", "session_expired")) {
            fake.answerWith(Reply.error(400, code));
            var r = call(port, "POST", "/api/v1/auth/refresh", "Cookie", "__Host-refresh=rt1", "Origin", SITE);
            assertThat(r.statusCode()).as(code).isEqualTo(401);
            assertThat(setCookie(r, "__Host-refresh")).as(code).contains("Max-Age=0", "Secure", "HttpOnly", "SameSite=Strict");
        }
        // Everything else: try again later, and keep the cookie.
        List<Reply> blips = List.of(Reply.slow(3000), Reply.error(429, "over_request_rate_limit"), Reply.error(500, "unexpected_failure"),
                Reply.error(502, "x"), Reply.error(503, "x"), Reply.error(400, "bad_json"), Reply.error(401, "no_authorization"),
                Reply.error(403, "not_admin"), new Reply(200, "oops", 0), new Reply(200, "{}", 0), Reply.error(400, "over_request_rate_limit"));
        for (Reply reply : blips) {
            fake.answerWith(reply);
            var r = call(port, "POST", "/api/v1/auth/refresh", "Cookie", "__Host-refresh=rt1", "Origin", SITE);
            assertThat(r.statusCode()).as(reply.json()).isEqualTo(503);
            assertThat(r.headers().firstValue("retry-after")).isPresent();
            assertThat(r.headers().map()).as(reply.json()).doesNotContainKey("set-cookie");
        }
    }

    @Test
    void refreshWithoutAUsableCookieIs401WithoutCallingSupabase() {
        var none = call(port, "POST", "/api/v1/auth/refresh", "Origin", SITE);
        assertThat(none.statusCode()).isEqualTo(401);
        assertThat(none.headers().map()).doesNotContainKey("set-cookie");
        var junk = call(port, "POST", "/api/v1/auth/refresh", "Origin", SITE, "Cookie", "__Host-refresh=" + "x".repeat(600));
        assertThat(junk.statusCode()).isEqualTo(401);
        assertThat(setCookie(junk, "__Host-refresh")).contains("Max-Age=0");
        assertThat(fake.requests).isEmpty();
        // A cookie under the old, non-__Host- name is ignored.
        assertThat(call(port, "POST", "/api/v1/auth/refresh", "Origin", SITE, "Cookie", "refresh=rt1").statusCode()).isEqualTo(401);
        assertThat(fake.requests).isEmpty();
    }

    @Test
    void logoutEndsOnlyThisDevicesSessionAndClearsTheCookieEvenWhenSupabaseFails() {
        fake.answerWith(r -> r.pathAndQuery().startsWith("/auth/v1/logout") ? new Reply(204, "", 0) : Reply.ok("access.for.logout", "rt2"));
        var r = call(port, "POST", "/api/v1/auth/logout", "Cookie", "__Host-refresh=rt1", "Origin", SITE);
        assertThat(r.statusCode()).isEqualTo(204);
        assertThat(setCookie(r, "__Host-refresh")).contains("Max-Age=0", "Secure", "HttpOnly", "SameSite=Strict");
        assertThat(fake.requests).hasSize(2);
        var out = fake.requests.get(1);
        assertThat(out.pathAndQuery()).isEqualTo("/auth/v1/logout?scope=local");
        assertThat(out.authorization()).isEqualTo("Bearer access.for.logout");

        for (Reply broken : List.of(Reply.slow(3000), Reply.error(500, "unexpected_failure"), Reply.error(429, "over_request_rate_limit"), Reply.error(400, "refresh_token_not_found"))) {
            fake.answerWith(broken);
            var down = call(port, "POST", "/api/v1/auth/logout", "Cookie", "__Host-refresh=rt1", "Origin", SITE);
            assertThat(down.statusCode()).as(broken.json()).isEqualTo(204);
            assertThat(setCookie(down, "__Host-refresh")).contains("Max-Age=0");
        }
        // No cookie: still fine, and still clears.
        var bare = call(port, "POST", "/api/v1/auth/logout", "Origin", SITE);
        assertThat(bare.statusCode()).isEqualTo(204);
        assertThat(setCookie(bare, "__Host-refresh")).contains("Max-Age=0");
    }

    @Test
    void getRequestsCannotRefreshOrLogOut() {
        for (String path : List.of("/api/v1/auth/refresh", "/api/v1/auth/logout")) {
            var r = call(port, "GET", path, "Origin", SITE, "Cookie", "__Host-refresh=rt1");
            assertThat(r.statusCode()).isIn(401, 404, 405);
        }
        assertThat(fake.requests).isEmpty();
    }

    static String challenge(String verifier) throws Exception {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII)));
    }

    static String expires(String setCookie) {
        var m = java.util.regex.Pattern.compile("Expires=([^;]+)").matcher(setCookie);
        return m.find() ? m.group(1) : "";
    }
}
