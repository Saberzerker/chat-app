package com.chatapp.auth;

import static com.chatapp.support.AuthHttp.callWithBody;
import static com.chatapp.support.AuthHttp.setCookie;
import static com.chatapp.support.LocalSupabase.DB_PASSWORD;
import static com.chatapp.support.LocalSupabase.DB_URL;
import static com.chatapp.support.LocalSupabase.DB_USER;
import static org.assertj.core.api.Assertions.assertThat;

import com.chatapp.config.AppProperties;
import com.chatapp.support.FakeSupabase;
import com.chatapp.support.FakeSupabase.Reply;
import com.chatapp.support.LocalSupabase;
import com.chatapp.support.Sandboxes;
import java.net.http.HttpResponse;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/** Supabase struggling: 503 with Retry-After (never 401, never a cookie), and the secret key never shows anywhere. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ExtendWith(OutputCaptureExtension.class)
class DemoFailureTests {

    static final FakeSupabase fake = new FakeSupabase();
    static final String SITE = "http://localhost:5173";
    static final String SECRET = "sb_secret_LEAKCHECK_9f3a";

    @LocalServerPort
    int port;

    @Autowired
    AppProperties props;

    @Autowired
    DemoCleanup cleanup;

    @DynamicPropertySource
    static void props(DynamicPropertyRegistry r) {
        r.add("app.supabase-url", fake::url);
        r.add("app.supabase-secret-key", () -> SECRET);
        r.add("app.site-url", () -> SITE);
        r.add("app.supabase-timeout-seconds", () -> 1);
        r.add("spring.datasource.url", () -> DB_URL);
        r.add("spring.datasource.username", () -> DB_USER);
        r.add("spring.datasource.password", () -> DB_PASSWORD);
    }

    @BeforeEach
    void reset() {
        fake.reset();
        Sandboxes.deleteAll();
    }

    @AfterAll
    static void cleanUp() {
        fake.close();
        Sandboxes.deleteAll();
    }

    /** A visitor with no sandbox yet, from an address of their own (so the per-address limit never gets in the way). */
    HttpResponse<String> demo() {
        return callWithBody(port, "POST", "/api/v1/auth/demo", "{\"username\":\"alice\"}", "Origin", SITE,
                "X-Forwarded-For", "10.3." + (int) (Math.random() * 250) + "." + (int) (Math.random() * 250));
    }

    /** A visitor who has a sandbox (made straight in the database), so only the login itself talks to Supabase. */
    HttpResponse<String> demoWithSandbox(String key) {
        return callWithBody(port, "POST", "/api/v1/auth/demo", "{\"username\":\"alice\"}", "Origin", SITE, "Cookie", "__Host-sandbox=" + key);
    }

    void assertTryAgainLater(HttpResponse<String> r, CapturedOutput out) {
        assertThat(r.statusCode()).isEqualTo(503);
        assertThat(r.headers().firstValue("retry-after")).isPresent();
        assertThat(r.headers().map()).doesNotContainKey("set-cookie");
        assertThat(r.body() + r.headers().map() + out.getAll() + props).doesNotContain("LEAKCHECK");
    }

    @Test
    void everyKindOfSupabaseTroubleIs503AndNeverLeaksTheKey(CapturedOutput out) {
        for (Reply bad : new Reply[] {Reply.error(429, "over_request_rate_limit"), Reply.error(500, "unexpected_failure"),
                Reply.error(502, "x"), Reply.error(401, "no_authorization"), Reply.error(403, "not_admin"),
                Reply.error(422, "weird"), Reply.slow(3000), new Reply(200, "not json", 0), new Reply(200, "{}", 0)}) {
            fake.answerWith(bad);
            assertTryAgainLater(demo(), out); // making a sandbox
            assertTryAgainLater(demoWithSandbox(Sandboxes.createWithKey()[1]), out); // logging into one
        }
    }

    @Test
    void aSandboxThatCouldNotBeMadeIsDeletedAgainAndLeavesNoProfileOrChat(CapturedOutput out) {
        // Supabase says yes to making the accounts, but the database has none (as if a step failed): the half-made sandbox is removed.
        fake.answerWith(new Reply(200, "{}", 0));
        assertTryAgainLater(demo(), out);
        assertThat(Sandboxes.count()).isZero();
        assertThat(LocalSupabase.count("select count(*) from public.demo_sandbox_starts")).as("a failed try does not use up the visitor's limit").isZero();
        assertThat(LocalSupabase.count("select count(*) from public.profiles where sandbox_id is not null")).isZero();
        assertThat(fake.requests.stream().filter(r -> r.method().equals("DELETE")).count()).isEqualTo(2);
    }

    @Test
    void aLinkForTheWrongUserIsNeverUsed(CapturedOutput out) {
        fake.answerWith(req -> req.pathAndQuery().endsWith("/generate_link")
                ? new Reply(200, "{\"id\":\"" + UUID.randomUUID() + "\",\"hashed_token\":\"h\",\"email\":\"a\",\"app_metadata\":{\"providers\":[\"github\"]}}", 0)
                : Reply.error(500, "unexpected"));
        assertTryAgainLater(demoWithSandbox(Sandboxes.createWithKey()[1]), out);
        assertThat(fake.requests).noneMatch(r -> r.pathAndQuery().contains("/verify"));
        assertThat(fake.requests).noneMatch(r -> r.method().equals("DELETE")); // a real person's account is never deleted
    }

    @Test
    void logoutIsQuickAndEndsTheSandboxEvenWhenSupabaseIsDownAndTheNextCleanupFinishesIt() {
        String[] box = Sandboxes.createWithKey();
        fake.answerWith(Reply.slow(3000)); // longer than the 1 second timeout of every call
        long t = System.nanoTime();
        var out = callWithBody(port, "POST", "/api/v1/auth/logout", null, "Origin", SITE, "Cookie", "__Host-refresh=rt1; __Host-sandbox=" + box[1]);
        assertThat((System.nanoTime() - t) / 1_000_000).isLessThan(2500);
        assertThat(out.statusCode()).isEqualTo(204);
        assertThat(setCookie(out, "__Host-refresh")).contains("Max-Age=0");
        assertThat(setCookie(out, "__Host-sandbox")).contains("Max-Age=0");
        assertThat(LocalSupabase.count("select count(*) from public.demo_sandbox_keys")).isZero();
        assertThat(Sandboxes.count()).isEqualTo(1); // Supabase would not delete its accounts
        // Not kept for 24 hours: a sandbox nobody holds a key to goes at the next cleanup.
        fake.answerWith(new Reply(200, "{}", 0));
        cleanup.deleteExpired();
        assertThat(Sandboxes.count()).isZero();
    }

    @Test
    void aSandboxStaysUntilSupabaseAgreesToDeleteItsAccounts() {
        String[] box = Sandboxes.createWithKey();
        LocalSupabase.exec("update public.demo_sandboxes set last_used_at = now() - interval '30 hours' where id = ?::uuid", box[0]);
        fake.answerWith(Reply.error(500, "unexpected"));
        cleanup.deleteExpired();
        assertThat(Sandboxes.count()).isEqualTo(1); // kept, so the next run tries again
        fake.answerWith(new Reply(200, "{}", 0));
        cleanup.deleteExpired();
        assertThat(Sandboxes.count()).isZero();
    }
}
