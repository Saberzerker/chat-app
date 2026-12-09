package com.chatapp.profile;

import static com.chatapp.support.LocalSupabase.API_URL;
import static com.chatapp.support.LocalSupabase.DB_PASSWORD;
import static com.chatapp.support.LocalSupabase.DB_URL;
import static com.chatapp.support.LocalSupabase.DB_USER;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.support.LocalSupabase;
import com.chatapp.support.SupabaseTestUsers;
import com.chatapp.support.SupabaseTestUsers.User;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.JsonNode;

/** GET /users with FEATURED_USERNAME set. Needs the local Supabase running. */
@SpringBootTest
@AutoConfigureMockMvc
class UserSearchTests {

    static final String RUN = UUID.randomUUID().toString().substring(0, 8);
    static final String FEATURED = "feat-" + RUN;
    static final SupabaseTestUsers users = new SupabaseTestUsers();
    static User caller;

    @Autowired
    MockMvc mvc;

    @DynamicPropertySource
    static void props(DynamicPropertyRegistry r) {
        r.add("app.supabase-url", () -> API_URL);
        r.add("spring.datasource.url", () -> DB_URL);
        r.add("spring.datasource.username", () -> DB_USER);
        r.add("spring.datasource.password", () -> DB_PASSWORD);
        r.add("app.featured-username", () -> FEATURED);
    }

    @BeforeAll
    static void createCaller() {
        caller = users.create("{}");
    }

    @BeforeEach
    void featuredExists() {
        if (LocalSupabase.count("select count(*) from public.profiles where username = ?", FEATURED) == 0) {
            users.createProfileOnly(FEATURED, "Featured Person");
        }
    }

    @AfterAll
    static void cleanUp() {
        users.deleteAll();
    }

    JsonNode search(User who, String q) throws Exception {
        String body = mvc.perform(get("/api/v1/users").param("q", q).header("Authorization", "Bearer " + who.token()))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return LocalSupabase.JSON.readTree(body);
    }

    List<String> usernames(JsonNode list) {
        List<String> out = new ArrayList<>();
        list.forEach(n -> out.add(n.get("username").asString()));
        return out;
    }

    @Test
    void emptySearchPutsFeaturedAccountFirst() throws Exception {
        users.createProfileOnly("aaa-" + RUN, "Aaa Person"); // sorts before the featured one
        assertThat(usernames(search(caller, "")).get(0)).isEqualTo(FEATURED);
    }

    @Test
    void featuredAccountIsLeftOutForItself() throws Exception {
        UUID featuredId = UUID.fromString(featuredId());
        // Search as the featured account itself: sign a token for its id with the project's key.
        String token = LocalSupabase.signWithRealKey(LocalSupabase.goodClaims(featuredId).build());
        String body = mvc.perform(get("/api/v1/users").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertThat(usernames(LocalSupabase.JSON.readTree(body))).doesNotContain(FEATURED);
    }

    @Test
    void missingFeaturedAccountBreaksNothing() throws Exception {
        LocalSupabase.exec("delete from auth.users where id = ?", UUID.fromString(featuredId()));
        users.createProfileOnly("bbb-" + RUN, "Bbb Person");
        assertThat(usernames(search(caller, ""))).isNotEmpty().doesNotContain(FEATURED);
    }

    @Test
    void callerIsNeverInTheirOwnResults() throws Exception {
        String me = LocalSupabase.JSON.readTree(mvc.perform(get("/api/v1/me").header("Authorization", "Bearer " + caller.token()))
                .andReturn().getResponse().getContentAsString()).get("username").asString();
        assertThat(usernames(search(caller, ""))).doesNotContain(me);
        assertThat(usernames(search(caller, me))).doesNotContain(me);
    }

    @Test
    void searchMatchesUsernameOrDisplayNameAndEscapesWildcards() throws Exception {
        users.createProfileOnly("find-" + RUN, "Zed Zebra " + RUN);
        assertThat(usernames(search(caller, "FIND-" + RUN))).containsExactly("find-" + RUN);
        assertThat(usernames(search(caller, "zebra " + RUN))).containsExactly("find-" + RUN);
        assertThat(search(caller, "%")).isEmpty();
        assertThat(search(caller, "_")).isEmpty();
        assertThat(search(caller, "no-such-person-" + RUN)).isEmpty();
    }

    @Test
    void resultsAreLimitedToTwenty() throws Exception {
        for (int i = 0; i < 25; i++) {
            users.createProfileOnly(String.format("many-%s-%02d", RUN, i), "Many " + i);
        }
        assertThat(search(caller, "many-" + RUN)).hasSize(ProfileService.USER_SEARCH_LIMIT);
        assertThat(search(caller, "").size()).isLessThanOrEqualTo(ProfileService.USER_SEARCH_LIMIT);
    }

    @Test
    void resultsHoldOnlyPublicFieldsAndNoEmail() throws Exception {
        users.createProfileOnly("pub-" + RUN, "Public Person");
        String body = mvc.perform(get("/api/v1/users").param("q", "pub-" + RUN).header("Authorization", "Bearer " + caller.token()))
                .andReturn().getResponse().getContentAsString();
        JsonNode first = LocalSupabase.JSON.readTree(body).get(0);
        Set<String> keys = new java.util.TreeSet<>();
        first.propertyNames().forEach(keys::add);
        assertThat(keys).containsExactlyInAnyOrder("id", "username", "display_name", "avatar_path", "github_username", "demo");
        assertThat(first.get("demo").asBoolean()).isFalse();
        assertThat(body).doesNotContain("@").doesNotContain("email");
    }

    @Test
    void searchMarksDemoProfiles() throws Exception {
        String username = "demo-" + RUN;
        users.createProfileOnly(username, "Demo Person");
        UUID id = UUID.fromString(LocalSupabase.query("select id from public.profiles where username = ?", username));
        User demoCaller = users.create("{}");
        mvc.perform(get("/api/v1/me").header("Authorization", "Bearer " + demoCaller.token())).andExpect(status().isOk());
        UUID sandbox = com.chatapp.support.Sandboxes.create();
        com.chatapp.support.Sandboxes.join(sandbox, demoCaller.id());
        com.chatapp.support.Sandboxes.join(sandbox, id);
        assertThat(LocalSupabase.count("select count(*) from public.profiles where sandbox_id = ? and id in (?, ?)", sandbox, demoCaller.id(), id)).isEqualTo(2);
        JsonNode result = search(demoCaller, username).get(0);
        assertThat(result.get("demo").asBoolean()).isTrue();
        assertThat(result.has("sandbox_id")).isFalse();
    }

    @Test
    void tooLongSearchIsRefused() throws Exception {
        mvc.perform(get("/api/v1/users").param("q", "x".repeat(51)).header("Authorization", "Bearer " + caller.token()))
                .andExpect(status().isBadRequest());
    }

    @Test
    void searchNeedsALogin() throws Exception {
        mvc.perform(get("/api/v1/users")).andExpect(status().isUnauthorized());
    }

    private static String featuredId() {
        try (var c = LocalSupabase.db(); var ps = c.prepareStatement("select id from public.profiles where username = ?")) {
            ps.setString(1, FEATURED);
            try (var rs = ps.executeQuery()) {
                rs.next();
                return rs.getString(1);
            }
        } catch (java.sql.SQLException e) {
            throw new IllegalStateException(e);
        }
    }
}
