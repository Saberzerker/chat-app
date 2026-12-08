package com.chatapp.profile;

import static com.chatapp.support.LocalSupabase.API_URL;
import static com.chatapp.support.LocalSupabase.DB_PASSWORD;
import static com.chatapp.support.LocalSupabase.DB_URL;
import static com.chatapp.support.LocalSupabase.DB_USER;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.support.SupabaseTestUsers;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;

/** FEATURED_USERNAME left empty (the default). Needs the local Supabase running. */
@SpringBootTest
@AutoConfigureMockMvc
class NoFeaturedUserTests {

    static final SupabaseTestUsers users = new SupabaseTestUsers();

    @Autowired
    MockMvc mvc;

    @DynamicPropertySource
    static void props(DynamicPropertyRegistry r) {
        r.add("app.supabase-url", () -> API_URL);
        r.add("spring.datasource.url", () -> DB_URL);
        r.add("spring.datasource.username", () -> DB_USER);
        r.add("spring.datasource.password", () -> DB_PASSWORD);
        r.add("app.featured-username", () -> "");
    }

    @AfterAll
    static void cleanUp() {
        users.deleteAll();
    }

    @Test
    void emptySettingBreaksNothing() throws Exception {
        var u = users.create("{}");
        mvc.perform(get("/api/v1/users").header("Authorization", "Bearer " + u.token())).andExpect(status().isOk());
    }
}
