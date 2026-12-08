package com.chatapp.health;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.containsStringIgnoringCase;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;

// No database or Supabase is running for these tests: the health check and CORS must work without them.
@SpringBootTest(properties = {
        "app.allowed-origins=http://localhost:5173,https://*.vercel.app",
        "app.supabase-url=http://127.0.0.1:1",
        "spring.datasource.url=jdbc:postgresql://127.0.0.1:1/none",
        "spring.datasource.username=nobody",
        "spring.datasource.password=nothing"})
@AutoConfigureMockMvc
class HealthControllerTests {

    @Autowired
    MockMvc mvc;

    @Test
    void returnsOk() throws Exception {
        mvc.perform(get("/api/v1/health"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ok"));
    }

    @Test
    void allowsListedOrigin() throws Exception {
        mvc.perform(get("/api/v1/health").header("Origin", "http://localhost:5173"))
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin", "http://localhost:5173"));
    }

    @Test
    void allowsWildcardOrigin() throws Exception {
        mvc.perform(get("/api/v1/health").header("Origin", "https://chat-git-x-me.vercel.app"))
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin", "https://chat-git-x-me.vercel.app"));
    }

    @Test
    void listedOriginMayPreflightPatchWithAuthorization() throws Exception {
        mvc.perform(options("/api/v1/me")
                        .header("Origin", "http://localhost:5173")
                        .header("Access-Control-Request-Method", "PATCH")
                        .header("Access-Control-Request-Headers", "authorization,content-type"))
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin", "http://localhost:5173"))
                .andExpect(header().string("Access-Control-Allow-Methods", containsString("PATCH")))
                .andExpect(header().string("Access-Control-Allow-Headers", containsStringIgnoringCase("authorization")));
    }

    @Test
    void unlistedOriginCannotPreflight() throws Exception {
        mvc.perform(options("/api/v1/me")
                        .header("Origin", "https://evil.example")
                        .header("Access-Control-Request-Method", "PATCH")
                        .header("Access-Control-Request-Headers", "authorization"))
                .andExpect(status().isForbidden());
    }

    @Test
    void everythingElseNeedsALogin() throws Exception {
        mvc.perform(get("/api/v1/me")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/users")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/nothing-here")).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/v1/health")).andExpect(status().isUnauthorized());
    }

    @Test
    void refusesOtherOrigin() throws Exception {
        mvc.perform(get("/api/v1/health").header("Origin", "https://evil.example"))
                .andExpect(status().isForbidden());
    }
}
