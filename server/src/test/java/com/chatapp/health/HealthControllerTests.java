package com.chatapp.health;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest(properties = "app.allowed-origins=http://localhost:5173,https://*.vercel.app")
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
    void refusesOtherOrigin() throws Exception {
        mvc.perform(get("/api/v1/health").header("Origin", "https://evil.example"))
                .andExpect(status().isForbidden());
    }
}
