package com.chatapp.github;

import static org.assertj.core.api.Assertions.assertThat;

import com.chatapp.support.FakeGitHub;
import com.chatapp.support.FakeGitHub.Res;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.JsonNode;

/** With GITHUB_TOKEN set, the overview is one GraphQL request, and the token goes to GitHub's API host only. */
@TestPropertySource(properties = {"github.token=test-token-value", "github.fresh-seconds=0", "github.user-fetches-per-minute=1000"})
class RepoViewerTokenTests extends RepoTestBase {

    private static String graph(String body) {
        return "{\"data\":{\"repository\":" + body + "}}";
    }

    private static final String REPO = "{\"nameWithOwner\":\"octo/g\",\"description\":null,\"isPrivate\":false,\"isArchived\":false,\"stargazerCount\":3,\"forkCount\":1,"
            + "\"pushedAt\":\"2026-01-01T00:00:00Z\",\"defaultBranchRef\":{\"name\":\"main\"},\"primaryLanguage\":{\"name\":\"Go\"},\"licenseInfo\":null,"
            + "\"repositoryTopics\":{\"nodes\":[{\"topic\":{\"name\":\"chat\"}}]},\"refs\":{\"totalCount\":40,\"nodes\":[{\"name\":\"main\"}]},"
            + "\"releases\":{\"nodes\":[{\"tagName\":\"v1\",\"name\":null,\"publishedAt\":\"p\",\"isPrerelease\":false,\"isDraft\":false}]},"
            + "\"r0\":null,\"r1\":null,\"r2\":{\"text\":\"plain <b>readme</b>\",\"isTruncated\":false,\"isBinary\":false},\"r3\":null}";

    @Test
    void overviewIsOneGraphQlRequestWithTheToken() throws Exception {
        github.answerWith(r -> Res.json(graph(REPO)));
        JsonNode j = json(call("/api/v1/repos/octo/g")).path("data");
        assertThat(github.requests).hasSize(1);
        FakeGitHub.Req req = github.requests.get(0);
        assertThat(req.method()).isEqualTo("POST");
        assertThat(req.target()).isEqualTo("/graphql");
        assertThat(req.headers()).containsEntry("authorization", "Bearer test-token-value");
        assertThat(req.body()).contains("\"o\":\"octo\"").contains("\"n\":\"g\"");
        assertThat(j.path("repo").path("full_name").asString()).isEqualTo("octo/g");
        assertThat(j.path("readme").path("name").asString()).isEqualTo("README");
        assertThat(j.path("readme").path("format").asString()).isEqualTo("text");
        assertThat(j.path("readme").path("text").asString()).isEqualTo("plain <b>readme</b>");
        assertThat(j.path("branches_truncated").asBoolean()).isTrue();
        assertThat(j.path("releases").size()).isEqualTo(1);
    }

    @Test
    void aPrivateOrMissingRepoLooksTheSameWithGraphQlToo() throws Exception {
        github.answerWith(r -> Res.json(graph(REPO.replace("\"isPrivate\":false", "\"isPrivate\":true"))));
        MvcResult priv = call("/api/v1/repos/octo/p1");
        github.answerWith(r -> Res.json("{\"data\":{\"repository\":null},\"errors\":[{\"type\":\"NOT_FOUND\",\"message\":\"Could not resolve\"}]}"));
        MvcResult missing = call("/api/v1/repos/octo/p2");
        github.answerWith(r -> Res.json(graph(REPO.replace("\"isPrivate\":false,", ""))));
        MvcResult unknown = call("/api/v1/repos/octo/p3");
        for (MvcResult r : new MvcResult[] {priv, missing, unknown}) {
            assertThat(r.getResponse().getStatus()).isEqualTo(404);
            assertThat(r.getResponse().getContentAsString()).isEqualTo("{\"code\":\"repo_not_found\"}");
        }
    }

    @Test
    void graphQlTroubleIsNotMistakenForAMissingRepo() throws Exception {
        github.answerWith(r -> Res.json("{\"data\":{\"repository\":null},\"errors\":[{\"type\":\"SERVICE_UNAVAILABLE\"}]}"));
        assertThat(call("/api/v1/repos/octo/t1").getResponse().getStatus()).isEqualTo(503);
        github.answerWith(r -> Res.json("{\"errors\":[{\"type\":\"RATE_LIMITED\",\"message\":\"API rate limit exceeded\"}]}"));
        client.clearWait();
        assertThat(call("/api/v1/repos/octo/t2").getResponse().getStatus()).isEqualTo(503);
        long calls = github.requests.size();
        assertThat(call("/api/v1/repos/octo/t3").getResponse().getStatus()).isEqualTo(503);
        assertThat(github.requests).hasSize((int) calls); // told to wait: no more calls
    }

    @Test
    void theTokenNeverFollowsARedirectToAnotherHost() throws Exception {
        try (FakeGitHub elsewhere = new FakeGitHub()) {
            github.answerWith(r -> Res.status(307, "location", elsewhere.url() + "/x"));
            assertThat(call("/api/v1/github/preview?url=https://github.com/octo/leak").getResponse().getStatus()).isEqualTo(503);
            assertThat(elsewhere.requests).isEmpty();
        }
    }

    @Test
    void aRejectedTokenIsATryLaterNotALeak() throws Exception {
        github.answerWith(r -> Res.status(401));
        MvcResult r = call("/api/v1/repos/octo/bad");
        assertThat(r.getResponse().getStatus()).isEqualTo(503);
        assertThat(r.getResponse().getContentAsString()).doesNotContain("test-token-value").doesNotContain("Bad credentials");
    }
}
