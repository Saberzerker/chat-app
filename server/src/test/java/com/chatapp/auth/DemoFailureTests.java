package com.chatapp.auth;

import static com.chatapp.support.AuthHttp.callWithBody;
import static com.chatapp.support.LocalSupabase.DB_PASSWORD;
import static com.chatapp.support.LocalSupabase.DB_URL;
import static com.chatapp.support.LocalSupabase.DB_USER;
import static org.assertj.core.api.Assertions.assertThat;

import com.chatapp.config.AppProperties;
import com.chatapp.support.FakeSupabase;
import com.chatapp.support.FakeSupabase.Reply;
import com.chatapp.support.LocalSupabase;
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
    static final String ALICE = "a11ce000-0000-4000-8000-000000000001";

    @LocalServerPort
    int port;

    @Autowired
    AppProperties props;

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
        DemoLoginTests.wipe();
    }

    @AfterAll
    static void cleanUp() {
        fake.close();
        DemoLoginTests.wipe();
    }

    HttpResponse<String> demo() {
        return callWithBody(port, "POST", "/api/v1/auth/demo", "{\"username\":\"alice\"}", "Origin", SITE);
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
            assertTryAgainLater(demo(), out);
        }
    }

    @Test
    void aLinkForTheWrongUserIsNeverUsed(CapturedOutput out) {
        fake.answerWith(req -> req.pathAndQuery().endsWith("/generate_link")
                ? new Reply(200, "{\"id\":\"" + UUID.randomUUID() + "\",\"hashed_token\":\"h\",\"email\":\"a\",\"app_metadata\":{\"providers\":[\"github\"]}}", 0)
                : Reply.error(500, "unexpected"));
        assertTryAgainLater(demo(), out);
        assertThat(fake.requests).noneMatch(r -> r.pathAndQuery().contains("/verify"));
        assertThat(fake.requests).noneMatch(r -> r.method().equals("DELETE")); // a real person's account is never deleted
    }

    @Test
    void whenTheDatabaseIsDownItIs503Too(CapturedOutput out) {
        // The link is for the right user; the database step then fails because the user does not exist in this database.
        LocalSupabase.exec("delete from auth.users where id = ?", UUID.fromString(ALICE));
        fake.answerWith(req -> req.pathAndQuery().endsWith("/generate_link")
                ? new Reply(200, "{\"id\":\"" + ALICE + "\",\"hashed_token\":\"h\"}", 0) : Reply.error(500, "unexpected"));
        var r = demo();
        assertThat(r.statusCode()).isIn(503);
        assertThat(r.headers().firstValue("retry-after")).isPresent();
        assertThat(r.body() + out.getAll()).doesNotContain("LEAKCHECK");
    }
}
