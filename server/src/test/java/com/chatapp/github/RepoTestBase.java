package com.chatapp.github;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import com.chatapp.support.FakeGitHub;
import java.util.Base64;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Repo viewer tests run against a stand-in GitHub, so they need neither Supabase, a database, the internet nor a
 * token. The login is a fake token for a made-up user.
 */
@SpringBootTest(properties = {
        "app.supabase-url=http://127.0.0.1:1",
        "spring.datasource.url=jdbc:postgresql://127.0.0.1:1/none",
        "spring.datasource.username=nobody",
        "spring.datasource.password=nothing"})
@AutoConfigureMockMvc
abstract class RepoTestBase {

    static final FakeGitHub github = new FakeGitHub();
    static final JsonMapper JSON = JsonMapper.builder().build();

    @Autowired
    MockMvc mvc;
    @Autowired
    GitHubClient client;

    @DynamicPropertySource
    static void props(DynamicPropertyRegistry r) {
        r.add("github.api-url", github::url);
    }

    @AfterAll
    static void stopFake() {
        github.reset();
    }

    @BeforeEach
    void fresh() {
        github.reset();
        client.clearWait();
    }

    MvcResult call(String path) throws Exception {
        return call(UUID.nameUUIDFromBytes("user".getBytes()).toString(), path);
    }

    MvcResult call(String user, String path) throws Exception {
        return mvc.perform(get(java.net.URI.create(path)).with(jwt().jwt(j -> j.subject(user)))).andReturn();
    }

    static JsonNode json(MvcResult r) throws Exception {
        return JSON.readTree(r.getResponse().getContentAsString());
    }

    /** What GitHub says about a repo. */
    static String repo(String full, boolean isPrivate) {
        return "{\"full_name\":\"" + full + "\",\"private\":" + isPrivate + ",\"visibility\":\"" + (isPrivate ? "private" : "public")
                + "\",\"default_branch\":\"main\",\"description\":\"<b>hi</b>\",\"stargazers_count\":5,\"forks_count\":1,\"language\":\"Java\","
                + "\"license\":{\"spdx_id\":\"MIT\"},\"topics\":[\"chat\"],\"archived\":false,\"pushed_at\":\"2026-01-01T00:00:00Z\"}";
    }

    /** The contents API's answer for a file. */
    static String file(byte[] bytes) {
        return "{\"type\":\"file\",\"size\":" + bytes.length + ",\"encoding\":\"base64\",\"content\":\"" + Base64.getMimeEncoder().encodeToString(bytes).replace("\r\n", "\\n") + "\"}";
    }
}
