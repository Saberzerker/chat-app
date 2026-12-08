package com.chatapp.github;

import static org.assertj.core.api.Assertions.assertThat;

import com.chatapp.support.FakeGitHub.Res;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MvcResult;

/** One user cannot use up GitHub's shared limit: three calls to GitHub a minute, answers from the saved copy are free. */
@TestPropertySource(properties = {"github.token=", "github.fresh-seconds=60", "github.user-fetches-per-minute=3"})
class RepoViewerLimitTests extends RepoTestBase {

    @Test
    void oneUserIsSlowedDownButOthersAndSavedAnswersAreNot() throws Exception {
        github.answerWith(r -> Res.json(repo(r.target().substring("/repos/".length()), false)));
        for (int i = 0; i < 10; i++) { // the same repo again and again costs GitHub one call
            assertThat(call("greedy", "/api/v1/github/preview?url=https://github.com/octo/one").getResponse().getStatus()).isEqualTo(200);
        }
        assertThat(github.requests).hasSize(1);
        assertThat(call("greedy", "/api/v1/github/preview?url=https://github.com/octo/two").getResponse().getStatus()).isEqualTo(200);
        assertThat(call("greedy", "/api/v1/github/preview?url=https://github.com/octo/three").getResponse().getStatus()).isEqualTo(200);
        MvcResult slow = call("greedy", "/api/v1/github/preview?url=https://github.com/octo/four");
        assertThat(slow.getResponse().getStatus()).isEqualTo(429);
        assertThat(slow.getResponse().getContentAsString()).contains("\"code\":\"rate_limited\"").contains("retry_after_seconds");
        assertThat(Long.parseLong(slow.getResponse().getHeader("Retry-After"))).isBetween(1L, 60L);
        assertThat(github.count("/repos/octo/four")).isZero();
        assertThat(call("greedy", "/api/v1/github/preview?url=https://github.com/octo/one").getResponse().getStatus()).isEqualTo(200);
        assertThat(call("polite", "/api/v1/github/preview?url=https://github.com/octo/four").getResponse().getStatus()).isEqualTo(200);
    }

    @Test
    void anAnswerOverTheSizeLimitIsATooLargeCodeNotATryLaterAndIsAskedOnlyOnce() throws Exception {
        String huge = "[{\"number\":1,\"title\":\"" + "x".repeat(4_100_000) + "\"}]";
        github.answerWith(r -> r.target().equals("/repos/octo/huge") ? Res.json(repo("octo/huge", false)) : Res.json(huge));
        for (int i = 0; i < 3; i++) {
            MvcResult r = call("big", "/api/v1/repos/octo/huge/pulls");
            assertThat(r.getResponse().getStatus()).isEqualTo(422);
            assertThat(r.getResponse().getContentAsString()).isEqualTo("{\"code\":\"too_large\"}");
        }
        assertThat(github.count("/repos/octo/huge/pulls")).isEqualTo(1);
    }
}
