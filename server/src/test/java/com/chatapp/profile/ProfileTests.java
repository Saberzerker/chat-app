package com.chatapp.profile;

import static com.chatapp.support.LocalSupabase.API_URL;
import static com.chatapp.support.LocalSupabase.DB_PASSWORD;
import static com.chatapp.support.LocalSupabase.DB_URL;
import static com.chatapp.support.LocalSupabase.DB_USER;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.startsWith;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.support.LocalSupabase;
import com.chatapp.support.SupabaseTestUsers;
import com.chatapp.support.SupabaseTestUsers.User;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

/** First login, GET and PATCH /me. Needs the local Supabase running. */
@SpringBootTest
@AutoConfigureMockMvc
class ProfileTests {

    static final SupabaseTestUsers users = new SupabaseTestUsers();

    @Autowired
    MockMvc mvc;

    @DynamicPropertySource
    static void props(DynamicPropertyRegistry r) {
        r.add("app.supabase-url", () -> API_URL);
        r.add("spring.datasource.url", () -> DB_URL);
        r.add("spring.datasource.username", () -> DB_USER);
        r.add("spring.datasource.password", () -> DB_PASSWORD);
    }

    @AfterAll
    static void cleanUp() {
        users.deleteAll();
    }

    ResultActions me(User u) throws Exception {
        return mvc.perform(get("/api/v1/me").header("Authorization", "Bearer " + u.token()));
    }

    long profileRows(UUID id) {
        return LocalSupabase.count("select count(*) from public.profiles where id = ?", id);
    }

    @Test
    void firstLoginCreatesOneProfileAndSecondLoginReusesIt() throws Exception {
        User u = users.create("{}");
        assertThat(profileRows(u.id())).isZero();
        String first = me(u).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String second = me(u).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertThat(profileRows(u.id())).isEqualTo(1);
        assertThat(second).isEqualTo(first);
    }

    @Test
    void githubUsernameComesFromTheGithubIdentityNotFromUserMetadata() throws Exception {
        String login = "Real-Gh-" + UUID.randomUUID().toString().substring(0, 8);
        // user_metadata is editable by the user, so a spoofed value there must be ignored.
        User u = users.create("{\"user_name\":\"spoofed-name\",\"preferred_username\":\"spoofed-name\",\"full_name\":\"Spoofed\"}");
        SupabaseTestUsers.addGithubIdentity(u.id(), login, "Real Person");
        me(u).andExpect(status().isOk())
                .andExpect(jsonPath("$.username").value(login.toLowerCase()))
                .andExpect(jsonPath("$.github_username").value(login.toLowerCase()))
                .andExpect(jsonPath("$.display_name").value("Real Person"));
    }

    @Test
    void statusSavesClearsAndIsCapped() throws Exception {
        User u = users.create("{}");
        patchMe(u, "{\"status\":\"  In a meeting \"}").andExpect(status().isOk()).andExpect(jsonPath("$.status").value("  In a meeting "));
        patchMe(u, "{\"bio\":\"x\"}").andExpect(status().isOk()).andExpect(jsonPath("$.status").value("  In a meeting "));
        patchMe(u, "{\"status\":\"\"}").andExpect(status().isOk()).andExpect(jsonPath("$.status").doesNotExist());
        patchMe(u, "{\"status\":\"" + "x".repeat(81) + "\"}").andExpect(status().isBadRequest());
        patchMe(u, "{\"status\":\"a\u0000b\"}").andExpect(status().isBadRequest());
        patchMe(u, "{\"status\":\"" + "x".repeat(80) + "\"}").andExpect(status().isOk());
    }

    ResultActions patchMe(User u, String json) throws Exception {
        return mvc.perform(patch("/api/v1/me").header("Authorization", "Bearer " + u.token())
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    ResultActions card(String bearer, Object id) throws Exception {
        var req = get("/api/v1/users/" + id);
        return mvc.perform(bearer == null ? req : req.header("Authorization", "Bearer " + bearer));
    }

    @Test
    void publicCardNeedsLoginAndHasOnlyPublicFields() throws Exception {
        User viewer = users.create("{}"), target = users.create("{}");
        me(viewer).andExpect(status().isOk());
        me(target).andExpect(status().isOk());
        patchMe(target, "{\"bio\":\"my bio\",\"status\":\"busy\",\"dnd\":true,\"dnd_message\":\"secret\",\"app_language\":\"de\"}").andExpect(status().isOk());
        card(null, target.id()).andExpect(status().isUnauthorized());
        String json = card(viewer.token(), target.id()).andExpect(status().isOk())
                .andExpect(jsonPath("$.bio").value("my bio")).andExpect(jsonPath("$.status").value("busy"))
                .andExpect(jsonPath("$.avatar_path").doesNotExist())
                .andReturn().getResponse().getContentAsString();
        assertThat(LocalSupabase.JSON.readTree(json).propertyNames())
                .containsExactlyInAnyOrder("id", "username", "display_name", "avatar_path", "github_username", "bio", "status", "demo");
        assertThat(LocalSupabase.JSON.readTree(json).get("demo").asBoolean()).isFalse();
        assertThat(json).doesNotContain("@").doesNotContain("secret");
        card(viewer.token(), UUID.randomUUID()).andExpect(status().isNotFound());
    }

    @Test
    void publicCardMarksDemoProfilesWithoutExposingTheirSandbox() throws Exception {
        User viewer = users.create("{}"), target = users.create("{}");
        me(viewer).andExpect(status().isOk());
        me(target).andExpect(status().isOk());
        UUID sandbox = com.chatapp.support.Sandboxes.create();
        com.chatapp.support.Sandboxes.join(sandbox, viewer.id());
        com.chatapp.support.Sandboxes.join(sandbox, target.id());
        String json = card(viewer.token(), target.id()).andExpect(status().isOk())
                .andExpect(jsonPath("$.demo").value(true)).andReturn().getResponse().getContentAsString();
        assertThat(json).doesNotContain("sandbox_id");
    }

    @Test
    void onlyGithubPhotoAddressesAreStoredAndTheyShowInSearchAndCard() throws Exception {
        String good = "https://avatars.githubusercontent.com/u/12345?v=4";
        User viewer = users.create("{}");
        User gh = users.create("{\"avatar_url\":\"https://evil.example/x.png\"}");
        String login = "pic-" + UUID.randomUUID().toString().substring(0, 8);
        SupabaseTestUsers.addGithubIdentity(gh.id(), login, "Pic", good);
        me(gh).andExpect(status().isOk()).andExpect(jsonPath("$.avatar_path").value(good));
        card(viewer.token(), gh.id()).andExpect(status().isOk()).andExpect(jsonPath("$.avatar_path").value(good))
                .andExpect(jsonPath("$.github_username").value(login));
        mvc.perform(get("/api/v1/users").param("q", "pic-").header("Authorization", "Bearer " + viewer.token()))
                .andExpect(jsonPath("$[0].avatar_path").value(good));
        for (String bad : new String[] {"https://evil.example/x.png", "http://avatars.githubusercontent.com/u/1",
                "https://avatars.githubusercontent.com.evil.example/u/1", "javascript:alert(1)", "https://avatars.githubusercontent.com/u/1\"onerror=x"}) {
            User u = users.create("{\"avatar_url\":\"" + good + "\"}");
            SupabaseTestUsers.addGithubIdentity(u.id(), "bad-" + UUID.randomUUID().toString().substring(0, 8), "Bad", bad.replace("\"", "\\\""));
            me(u).andExpect(status().isOk()).andExpect(jsonPath("$.avatar_path").doesNotExist());
        }
        User google = users.create("{\"avatar_url\":\"" + good + "\"}");
        me(google).andExpect(status().isOk()).andExpect(jsonPath("$.avatar_path").doesNotExist());
        card(viewer.token(), google.id()).andExpect(jsonPath("$.github_username").doesNotExist());
        // The database refuses a foreign address even if code were wrong.
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> LocalSupabase.exec(
                "update public.profiles set avatar_path = 'https://evil.example/x.png' where id = ?", gh.id()))
                .hasMessageContaining("profiles_avatar_github_only");
    }

    @Test
    void aNonGithubPhotoIsNotOverwrittenByTheGithubSync() throws Exception {
        String good = "https://avatars.githubusercontent.com/u/777?v=4", upload = "uploads/me.png";
        User u = users.create("{}");
        SupabaseTestUsers.addGithubIdentity(u.id(), "keep-" + UUID.randomUUID().toString().substring(0, 8), "Keep", good);
        me(u).andExpect(jsonPath("$.avatar_path").value(good));
        // The check allows only GitHub addresses today (stage 4 relaxes it), so lift it for this one row.
        LocalSupabase.exec("alter table public.profiles drop constraint profiles_avatar_github_only");
        try {
            LocalSupabase.exec("update public.profiles set avatar_path = ? where id = ?", upload, u.id());
            me(u).andExpect(status().isOk()).andExpect(jsonPath("$.avatar_path").value(upload));
        } finally {
            LocalSupabase.exec("update public.profiles set avatar_path = null where id = ?", u.id());
            LocalSupabase.exec("alter table public.profiles add constraint profiles_avatar_github_only check (avatar_path is null or (char_length(avatar_path) <= 300 and avatar_path ~ '^https://avatars[.]githubusercontent[.]com/[A-Za-z0-9._~/%-]+([?][A-Za-z0-9._~%=&-]*)?$'))");
        }
        me(u).andExpect(jsonPath("$.avatar_path").value(good));
    }

    @Test
    void withoutGithubTheUsernameIsGeneratedAndUserMetadataIsIgnored() throws Exception {
        User u = users.create("{\"user_name\":\"spoofed-name\",\"github_username\":\"spoofed-name\"}");
        me(u).andExpect(status().isOk())
                .andExpect(jsonPath("$.username", startsWith("user-")))
                .andExpect(jsonPath("$.github_username").doesNotExist());
    }

    @Test
    void sameGithubLoginOnTwoAccountsStillGivesUniqueUsernames() throws Exception {
        String login = "dup-" + UUID.randomUUID().toString().substring(0, 8);
        User a = users.create("{}");
        User b = users.create("{}");
        SupabaseTestUsers.addGithubIdentity(a.id(), login, "A");
        SupabaseTestUsers.addGithubIdentity(b.id(), login, "B");
        String ua = LocalSupabase.JSON.readTree(me(a).andReturn().getResponse().getContentAsString()).get("username").asString();
        String ub = LocalSupabase.JSON.readTree(me(b).andReturn().getResponse().getContentAsString()).get("username").asString();
        assertThat(Set.of(ua, ub)).hasSize(2);
        assertThat(ua).isEqualTo(login);
        assertThat(ub).startsWith(login + "-");
    }

    @Test
    void simultaneousFirstLoginsGiveOneProfile() throws Exception {
        User u = users.create("{}");
        List<String> bodies = simultaneously(8, () -> me(u).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertThat(profileRows(u.id())).isEqualTo(1);
        assertThat(Set.copyOf(bodies)).hasSize(1);
    }

    @Test
    void simultaneousFirstLoginsOfTwoAccountsWithTheSameGithubLoginStayUnique() throws Exception {
        String login = "race-" + UUID.randomUUID().toString().substring(0, 8);
        User a = users.create("{}");
        User b = users.create("{}");
        SupabaseTestUsers.addGithubIdentity(a.id(), login, "A");
        SupabaseTestUsers.addGithubIdentity(b.id(), login, "B");
        List<Callable<String>> calls = new ArrayList<>();
        for (int i = 0; i < 6; i++) {
            User who = i % 2 == 0 ? a : b;
            calls.add(() -> me(who).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        }
        ExecutorService pool = Executors.newFixedThreadPool(6);
        try {
            for (Future<String> f : pool.invokeAll(calls)) {
                f.get();
            }
        } finally {
            pool.shutdown();
        }
        assertThat(profileRows(a.id())).isEqualTo(1);
        assertThat(profileRows(b.id())).isEqualTo(1);
        assertThat(LocalSupabase.count("select count(distinct username) from public.profiles where id in (?, ?)", a.id(), b.id())).isEqualTo(2);
    }

    @Test
    void meNeverContainsAnEmail() throws Exception {
        User u = users.create("{}");
        String body = me(u).andReturn().getResponse().getContentAsString();
        assertThat(body).doesNotContain("@").doesNotContain("email");
    }

    @Test
    void patchChangesOnlyAllowedFields() throws Exception {
        User u = users.create("{}");
        String username = LocalSupabase.JSON.readTree(me(u).andReturn().getResponse().getContentAsString()).get("username").asString();
        mvc.perform(patch("/api/v1/me").header("Authorization", "Bearer " + u.token()).contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"display_name":"  New Name ","bio":"hello","dnd":true,"dnd_message":"away","app_language":"ar",
                                 "message_language":"fr","username":"hacked","github_username":"hacked","id":"%s"}""".formatted(UUID.randomUUID())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.display_name").value("New Name"))
                .andExpect(jsonPath("$.bio").value("hello"))
                .andExpect(jsonPath("$.dnd").value(true))
                .andExpect(jsonPath("$.dnd_message").value("away"))
                .andExpect(jsonPath("$.app_language").value("ar"))
                .andExpect(jsonPath("$.message_language").value("fr"))
                .andExpect(jsonPath("$.username").value(username))
                .andExpect(jsonPath("$.id").value(u.id().toString()))
                .andExpect(jsonPath("$.github_username").doesNotExist());
        // Leaving fields out keeps them; an empty value clears them.
        mvc.perform(patch("/api/v1/me").header("Authorization", "Bearer " + u.token()).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"bio\":\"\",\"message_language\":\"\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bio").doesNotExist())
                .andExpect(jsonPath("$.message_language").doesNotExist())
                .andExpect(jsonPath("$.display_name").value("New Name"))
                .andExpect(jsonPath("$.dnd").value(true));
    }

    @Test
    void patchRefusesBadValues() throws Exception {
        User u = users.create("{}");
        for (String bad : List.of("{\"display_name\":\"   \"}", "{\"display_name\":\"" + "x".repeat(51) + "\"}",
                "{\"bio\":\"" + "x".repeat(301) + "\"}", "{\"app_language\":\"not a language\"}", "{\"dnd\":\"maybe\"}")) {
            mvc.perform(patch("/api/v1/me").header("Authorization", "Bearer " + u.token()).contentType(MediaType.APPLICATION_JSON).content(bad))
                    .andExpect(status().isBadRequest());
        }
    }

    @Test
    void patchRefusesUnusualWhitespaceAndNul() throws Exception {
        User u = users.create("{}");
        for (String bad : List.of("{\"display_name\":\"\\u2003\\u00a0\"}", "{\"display_name\":\"\\u200b\"}", "{\"display_name\":\"\\u3164\"}",
                "{\"display_name\":\"a\\u0000b\"}", "{\"bio\":\"a\\u0000b\"}", "{\"dnd_message\":\"\\u0000\"}")) {
            mvc.perform(patch("/api/v1/me").header("Authorization", "Bearer " + u.token()).contentType(MediaType.APPLICATION_JSON).content(bad))
                    .andExpect(status().isBadRequest());
        }
    }

    @Test
    void aProviderNameIsCutAtFiftyCharactersWithoutSplittingAnEmoji() throws Exception {
        User u = users.create("{}");
        String name = "a".repeat(49) + "\uD83D\uDE00\uD83D\uDE00";
        SupabaseTestUsers.addGithubIdentity(u.id(), "emoji-" + UUID.randomUUID().toString().substring(0, 8), name);
        String shown = LocalSupabase.JSON.readTree(me(u).andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).get("display_name").asString();
        assertThat(shown).isEqualTo("a".repeat(49) + "\uD83D\uDE00");
    }

    @Test
    void aBlankProviderNameFallsBackToTheUsername() throws Exception {
        User u = users.create("{}");
        SupabaseTestUsers.addGithubIdentity(u.id(), "blank-" + UUID.randomUUID().toString().substring(0, 8), "\u2003\u200b");
        var json = LocalSupabase.JSON.readTree(me(u).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertThat(json.get("display_name").asString()).isEqualTo(json.get("username").asString());
    }

    @Test
    void patchWithoutLoginIsRefused() throws Exception {
        mvc.perform(patch("/api/v1/me").contentType(MediaType.APPLICATION_JSON).content("{\"bio\":\"x\"}"))
                .andExpect(status().isUnauthorized());
    }

    static <T> List<T> simultaneously(int n, Callable<T> call) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(n);
        try {
            List<Future<T>> futures = pool.invokeAll(java.util.Collections.nCopies(n, call));
            List<T> out = new ArrayList<>();
            for (Future<T> f : futures) {
                out.add(f.get());
            }
            return out;
        } finally {
            pool.shutdown();
        }
    }
}
