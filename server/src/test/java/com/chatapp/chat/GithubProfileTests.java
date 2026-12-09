package com.chatapp.chat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.support.FakeGitHub;
import com.chatapp.support.FakeGitHub.Res;
import com.chatapp.support.SupabaseTestUsers;
import com.chatapp.support.SupabaseTestUsers.User;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import tools.jackson.databind.JsonNode;

/** GET /users/{id}/github: public data only, 404 without GitHub, saved data with its age when GitHub is down, no token leak. */
@TestPropertySource(properties = {"github.token=test-token-value", "github.profile-fresh-seconds=2", "github.user-fetches-per-minute=1000"})
class GithubProfileTests extends ChatTestBase {

    static final FakeGitHub github = new FakeGitHub();

    @DynamicPropertySource
    static void githubProps(DynamicPropertyRegistry r) {
        r.add("github.api-url", github::url);
    }

    @org.springframework.beans.factory.annotation.Autowired
    com.chatapp.github.GitHubClient client;

    static String graph(String user) {
        return "{\"data\":{\"user\":" + user + "}}";
    }

    /** One public non-fork repo (Java 300, Go 100), a fork that must not count, and two days of contributions. */
    static final String USER = "{\"login\":\"OctoCat\",\"url\":\"https://github.com/octocat\",\"createdAt\":\"2020-01-01T00:00:00Z\","
            + "\"followers\":{\"totalCount\":7},\"repositories\":{\"totalCount\":12,\"nodes\":["
            + "{\"isFork\":false,\"languages\":{\"edges\":[{\"size\":300,\"node\":{\"name\":\"Java\"}},{\"size\":100,\"node\":{\"name\":\"Go\"}}]}},"
            + "{\"isFork\":true,\"languages\":{\"edges\":[{\"size\":9999,\"node\":{\"name\":\"Rust\"}}]}}]},"
            + "\"contributionsCollection\":{\"contributionCalendar\":{\"totalContributions\":42,\"weeks\":[{\"contributionDays\":["
            + "{\"date\":\"2026-12-07\",\"contributionCount\":40},{\"date\":\"2026-12-08\",\"contributionCount\":2}]}]}}}";

    @BeforeEach
    void fresh() {
        github.reset();
        client.clearWait();
    }

    /** A user with a GitHub login nobody else used, because answers are cached by login. */
    User githubUser() throws Exception {
        String login = "u" + UUID.randomUUID().toString().substring(0, 8);
        User u = users.create("{}");
        SupabaseTestUsers.addGithubIdentity(u.id(), login, "Name");
        getAs(u, "/api/v1/me").andExpect(status().isOk());
        return u;
    }

    static String path(User u) {
        return "/api/v1/users/" + u.id() + "/github";
    }

    @Test
    void givesPublicCountsFollowersReposLanguagesAndAgeUsingTheToken() throws Exception {
        github.answerWith(r -> Res.json(graph(USER)));
        User viewer = user();
        var res = getAs(viewer, path(githubUser())).andExpect(status().isOk());
        JsonNode j = body(res).path("data");
        assertThat(j.path("followers").asInt()).isEqualTo(7);
        assertThat(j.path("public_repos").asInt()).isEqualTo(12);
        assertThat(j.path("created_at").asString()).isEqualTo("2020-01-01T00:00:00Z");
        assertThat(j.path("contributions_total").asInt()).isEqualTo(42);
        assertThat(j.path("days").size()).isEqualTo(2);
        assertThat(j.path("days").get(0).path("count").asInt()).isEqualTo(40);
        assertThat(j.path("languages").size()).isEqualTo(2); // the fork's Rust is left out
        assertThat(j.path("languages").get(0).path("name").asString()).isEqualTo("Java");
        assertThat(j.path("languages").get(0).path("percent").asInt()).isEqualTo(75);
        FakeGitHub.Req req = github.requests.get(0);
        assertThat(req.target()).isEqualTo("/graphql");
        assertThat(req.headers()).containsEntry("authorization", "Bearer test-token-value");
        assertThat(req.body()).contains("PUBLIC"); // never the private repos
    }

    @Test
    void aPersonWithoutGithubOrWithoutAProfileGets404AndGitHubIsNotAsked() throws Exception {
        User viewer = user();
        getAs(viewer, path(user())).andExpect(status().isNotFound());
        getAs(viewer, "/api/v1/users/" + UUID.randomUUID() + "/github").andExpect(status().isNotFound());
        getAs(viewer, "/api/v1/users/not-a-uuid/github").andExpect(status().isNotFound());
        assertThat(github.requests).isEmpty();
    }

    @Test
    void aGithubLoginGithubDoesNotKnowIs404() throws Exception {
        github.answerWith(r -> Res.json("{\"data\":{\"user\":null},\"errors\":[{\"type\":\"NOT_FOUND\"}]}"));
        getAs(user(), path(githubUser())).andExpect(status().isNotFound());
    }

    @Test
    void needsALogin() throws Exception {
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(path(githubUser()))).andExpect(status().isUnauthorized());
    }

    @Test
    void theAnswerIsSavedForAWhile() throws Exception {
        github.answerWith(r -> Res.json(graph(USER)));
        User viewer = user();
        String p = path(githubUser());
        getAs(viewer, p).andExpect(status().isOk());
        getAs(viewer, p).andExpect(status().isOk());
        assertThat(github.requests).hasSize(1);
    }

    @Test
    void githubDownShowsTheSavedCopyWithItsAgeOrATryLaterWithoutLeakingTheToken() throws Exception {
        github.answerWith(r -> Res.json(graph(USER)));
        User viewer = user();
        String p = path(githubUser());
        JsonNode first = body(getAs(viewer, p).andExpect(status().isOk()));
        Thread.sleep(2100); // the copy is now old enough to ask GitHub again

        github.answerWith(r -> Res.status(500));
        JsonNode saved = body(getAs(viewer, p).andExpect(status().isOk()));
        assertThat(saved.path("stale").asBoolean()).isTrue();
        assertThat(saved.path("age_seconds").asLong(-1)).isGreaterThanOrEqualTo(2);
        assertThat(saved.path("data")).isEqualTo(first.path("data"));

        client.clearWait();
        String none = getAs(viewer, path(githubUser())).andExpect(status().isServiceUnavailable()).andReturn().getResponse().getContentAsString();
        assertThat(none).contains("\"code\":\"github_unavailable\"").doesNotContain("test-token-value");
    }
}
