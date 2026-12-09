package com.chatapp.chat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.support.FakeGitHub.Res;
import com.chatapp.support.LocalSupabase;
import com.chatapp.support.Sandboxes;
import com.chatapp.support.SupabaseTestUsers;
import com.chatapp.support.SupabaseTestUsers.User;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;

/** The sandbox wall on repo rooms (preview, join requests, approvals) and on the GitHub card: nothing crosses it, in either direction. */
@TestPropertySource(properties = {"github.token=test-token-value", "github.profile-fresh-seconds=2", "github.user-fetches-per-minute=1000"})
class RepoWallTests extends ChatTestBase {

    static User r1, r2, a1, b1;
    static UUID sandbox;

    @DynamicPropertySource
    static void githubProps(DynamicPropertyRegistry r) {
        r.add("github.api-url", GithubProfileTests.github::url);
    }

    @BeforeAll
    static void sandboxRow() {
        sandbox = Sandboxes.create();
    }

    @AfterAll
    static void remove() {
        users.deleteAll();
        Sandboxes.deleteAll();
    }

    private void ensurePeople() throws Exception {
        if (r1 != null) {
            return;
        }
        r1 = user();
        r2 = user();
        a1 = user();
        b1 = user();
        Sandboxes.join(sandbox, a1.id());
        Sandboxes.join(sandbox, b1.id());
    }

    /** A repo room made straight in the database (no GitHub needed), with its creator as the only admin. */
    private UUID roomOf(User admin) {
        UUID chat = UUID.randomUUID();
        LocalSupabase.exec("insert into public.conversations (id, type, name, created_by) values (?, 'repo', 'acme/wall', ?)", chat, admin.id());
        LocalSupabase.exec("insert into public.repo_rooms (conversation_id, repo_owner, repo_name) values (?, 'acme', 'wall')", chat);
        LocalSupabase.exec("insert into public.conversation_members (conversation_id, user_id, role) values (?, ?, 'admin')", chat, admin.id());
        return chat;
    }

    private static String room(UUID chat) {
        return "/api/v1/conversations/" + chat;
    }

    @Test
    void aRoomCanNotBeSeenOrAskedAcrossTheWallButCanBeOnItsOwnSide() throws Exception {
        ensurePeople();
        UUID real = roomOf(r1);
        UUID boxed = roomOf(a1);
        for (Object[] c : new Object[][] {{a1, real}, {b1, real}, {r2, boxed}, {r1, boxed}}) {
            User who = (User) c[0];
            String base = room((UUID) c[1]);
            getAs(who, base + "/preview").andExpect(status().isNotFound());
            postAs(who, base + "/join-requests", "{}").andExpect(status().isNotFound());
            assertThat(LocalSupabase.count("select count(*) from public.join_requests where conversation_id = ?::uuid and user_id = ?", c[1].toString(), who.id())).isZero();
        }
        getAs(r2, room(real) + "/preview").andExpect(status().isOk());
        postAs(r2, room(real) + "/join-requests", "{}").andExpect(status().isCreated());
        getAs(b1, room(boxed) + "/preview").andExpect(status().isOk());
        postAs(b1, room(boxed) + "/join-requests", "{}").andExpect(status().isCreated());
    }

    @Test
    void approvingARequestFromAcrossTheWallIsRefusedAndLeavesItWaiting() throws Exception {
        ensurePeople();
        UUID real = roomOf(r1);
        UUID id = UUID.randomUUID();
        LocalSupabase.exec("insert into public.join_requests (id, conversation_id, user_id) values (?, ?, ?)", id, real, a1.id());
        patchAs(r1, room(real) + "/join-requests/" + id, "{\"status\":\"approved\"}").andExpect(status().isNotFound());
        assertThat(LocalSupabase.count("select count(*) from public.join_requests where id = ?::uuid and status = 'pending'", id.toString())).isEqualTo(1);
        assertThat(LocalSupabase.count("select count(*) from public.conversation_members where conversation_id = ?::uuid and user_id = ?", real.toString(), a1.id())).isZero();
        // Control: the same approval from the same side works.
        UUID ok = UUID.randomUUID();
        LocalSupabase.exec("insert into public.join_requests (id, conversation_id, user_id) values (?, ?, ?)", ok, real, r2.id());
        patchAs(r1, room(real) + "/join-requests/" + ok, "{\"status\":\"approved\"}").andExpect(status().isOk());
        assertThat(LocalSupabase.count("select count(*) from public.conversation_members where conversation_id = ?::uuid and user_id = ?", real.toString(), r2.id())).isEqualTo(1);
    }

    @Test
    void theGithubCardOfSomeoneAcrossTheWallIsNotFound() throws Exception {
        ensurePeople();
        GithubProfileTests.github.reset();
        GithubProfileTests.github.answerWith(r -> Res.json(GithubProfileTests.graph(GithubProfileTests.USER)));
        for (User u : new User[] {r2, b1}) {
            SupabaseTestUsers.addGithubIdentity(u.id(), "w" + UUID.randomUUID().toString().substring(0, 8), "Name");
            getAs(u, "/api/v1/me").andExpect(status().isOk());
        }
        getAs(r1, "/api/v1/users/" + r2.id() + "/github").andExpect(status().isOk());
        getAs(a1, "/api/v1/users/" + b1.id() + "/github").andExpect(status().isOk());
        getAs(a1, "/api/v1/users/" + r2.id() + "/github").andExpect(status().isNotFound());
        getAs(r1, "/api/v1/users/" + b1.id() + "/github").andExpect(status().isNotFound());
    }
}
