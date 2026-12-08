package com.chatapp.chat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.support.FakeGitHub;
import com.chatapp.support.FakeGitHub.Res;
import com.chatapp.support.LocalSupabase;
import com.chatapp.support.SupabaseTestUsers;
import com.chatapp.support.SupabaseTestUsers.User;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Import;
import org.springframework.context.event.EventListener;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import tools.jackson.databind.JsonNode;

/** Repo rooms: who may create, see, ask, decide; what non-members learn; races; limits; GitHub trouble. Needs the local Supabase. */
@Import(RepoRoomTests.Listener.class)
class RepoRoomTests extends ChatTestBase {

    static final FakeGitHub github = new FakeGitHub();
    static final List<JoinRequestChanged> joinEvents = new CopyOnWriteArrayList<>();

    @TestConfiguration
    static class Listener {
        @EventListener
        void on(JoinRequestChanged e) {
            joinEvents.add(e);
        }
    }

    @DynamicPropertySource
    static void githubProps(DynamicPropertyRegistry r) {
        r.add("github.api-url", github::url);
    }

    @org.springframework.beans.factory.annotation.Autowired
    com.chatapp.github.GitHubClient client;

    static final String CHATS = "/api/v1/conversations";

    /** Every repo is public unless a test says otherwise. */
    @BeforeEach
    void publicRepos() {
        github.reset();
        client.clearWait(); // an earlier test's "GitHub is down" must not leak
        github.answerWith(r -> r.target().startsWith("/repos/") ? Res.json(repoJson(r.target().substring(7).split("[?]")[0], false)) : Res.status(404));
        joinEvents.clear();
    }

    static String repoJson(String full, boolean isPrivate) {
        return "{\"full_name\":\"" + full + "\",\"private\":" + isPrivate + ",\"visibility\":\"" + (isPrivate ? "private" : "public")
                + "\",\"default_branch\":\"main\",\"stargazers_count\":1,\"forks_count\":0,\"archived\":false}";
    }

    /** A name nobody used before: GitHub answers are cached for a minute across tests. */
    static String repoName() {
        return "r" + UUID.randomUUID().toString().substring(0, 8);
    }

    User githubUser(String login) throws Exception {
        User u = users.create("{}");
        SupabaseTestUsers.addGithubIdentity(u.id(), login, "Name");
        getAs(u, "/api/v1/me").andExpect(status().isOk());
        return u;
    }

    UUID room(User admin, String owner, String name, boolean historyOpen) throws Exception {
        var r = postAs(admin, CHATS, json(Map.of("type", "repo", "repo_url", "https://github.com/" + owner + "/" + name, "history_open", historyOpen)));
        return UUID.fromString(body(r.andExpect(status().isCreated())).get("id").asString());
    }

    UUID room(User admin) throws Exception {
        return room(admin, "acme", repoName(), false);
    }

    UUID ask(User u, UUID room) throws Exception {
        return UUID.fromString(body(postAs(u, requests(room), "{}").andExpect(status().is2xxSuccessful())).get("id").asString());
    }

    static String requests(UUID room) {
        return CHATS + "/" + room + "/join-requests";
    }

    void decide(User admin, UUID room, UUID req, String status) throws Exception {
        patchAs(admin, requests(room) + "/" + req, json(Map.of("status", status))).andExpect(status().isOk());
    }

    void addAdmin(User admin, UUID room, User other) throws Exception {
        postAs(admin, CHATS + "/" + room + "/members", json(Map.of("user_ids", List.of(other.id())))).andExpect(status().isOk());
        patchAs(admin, CHATS + "/" + room + "/members/" + other.id(), json(Map.of("role", "admin"))).andExpect(status().isOk());
    }

    boolean member(UUID room, User u) {
        return LocalSupabase.count("select count(*) from public.conversation_members where conversation_id = ? and user_id = ? and left_at_seq is null", room, u.id()) == 1;
    }

    JsonNode preview(User u, UUID room) throws Exception {
        return body(getAs(u, CHATS + "/" + room + "/preview").andExpect(status().isOk()));
    }

    JsonNode messages(User u, UUID chat) throws Exception {
        return body(getAs(u, CHATS + "/" + chat + "/messages").andExpect(status().isOk())).get("messages");
    }

    String roomJson(String url) {
        return json(Map.of("type", "repo", "repo_url", url));
    }

    // ---- creating ----

    @Test
    void creatorIsAdminAndRoomShowsItsRepo() throws Exception {
        User a = githubUser("acmeowner");
        String name = repoName();
        JsonNode c = body(postAs(a, CHATS, roomJson("https://github.com/AcmeOwner/" + name)).andExpect(status().isCreated()));
        assertThat(c.get("type").asString()).isEqualTo("repo");
        assertThat(c.get("repo").get("owner").asString()).isEqualTo("AcmeOwner");
        assertThat(c.get("repo").get("name").asString()).isEqualTo(name);
        assertThat(c.get("repo").get("owner_verified").asBoolean()).isTrue();
        assertThat(c.get("members")).hasSize(1);
        assertThat(c.get("members").get(0).get("role").asString()).isEqualTo("admin");
        // other chat types carry repo: null
        assertThat(body(getAs(a, CHATS + "/" + startChat(a, user())).andExpect(status().isOk())).get("repo").isNull()).isTrue();
    }

    @Test
    void anyoneMayMakeARoomForAnyPublicRepoButIsNotVerifiedAsItsOwner() throws Exception {
        User google = user(); // no GitHub identity
        UUID id = room(google, "somebody", repoName(), false);
        assertThat(body(getAs(google, CHATS + "/" + id).andExpect(status().isOk())).get("repo").get("owner_verified").asBoolean()).isFalse();
        User other = githubUser("not-the-owner");
        UUID id2 = room(other, "somebody", repoName(), false);
        assertThat(body(getAs(other, CHATS + "/" + id2).andExpect(status().isOk())).get("repo").get("owner_verified").asBoolean()).isFalse();
    }

    @Test
    void privateMissingOrBadLinksMakeNoRoom() throws Exception {
        User a = user();
        String hidden = repoName();
        github.answerWith(r -> Res.json(repoJson("acme/" + hidden, true)));
        postAs(a, CHATS, roomJson("https://github.com/acme/" + hidden)).andExpect(status().isNotFound());
        github.answerWith(r -> Res.status(404));
        postAs(a, CHATS, roomJson("https://github.com/acme/" + repoName())).andExpect(status().isNotFound());
        for (String bad : new String[] {"https://evil.example/acme/x", "http://github.com/acme/x", "https://github.com/acme", "not a link", ""}) {
            postAs(a, CHATS, roomJson(bad)).andExpect(status().isBadRequest());
        }
        postAs(a, CHATS, json(Map.of("type", "repo"))).andExpect(status().isBadRequest());
        assertThat(LocalSupabase.count("select count(*) from public.conversations where created_by = ?", a.id())).isZero();
    }

    @Test
    void githubDownMeansNoRoomAndATryLaterAnswer() throws Exception {
        User a = user();
        github.answerWith(r -> Res.status(500));
        postAs(a, CHATS, roomJson("https://github.com/acme/" + repoName())).andExpect(status().isServiceUnavailable());
        assertThat(LocalSupabase.count("select count(*) from public.conversations where created_by = ?", a.id())).isZero();
    }

    @Test
    void roomsPerPersonAreLimitedPerHour() throws Exception {
        User a = user();
        for (int i = 0; i < RepoRoomService.ROOMS_PER_HOUR; i++) {
            room(a);
        }
        postAs(a, CHATS, roomJson("https://github.com/acme/" + repoName())).andExpect(status().isTooManyRequests());
        room(user()); // per person
        LocalSupabase.exec("update public.conversations set created_at = now() - interval '2 hours' where created_by = ?", a.id());
        room(a);
    }

    @Test
    void roomsInTotalAreLimited() throws Exception {
        User a = user();
        for (int i = 0; i < RepoRoomService.ROOMS_TOTAL; i++) {
            LocalSupabase.exec("insert into public.conversations (type, name, created_by, created_at) values ('repo', 'x', ?, now() - interval '3 days')", a.id());
        }
        try {
            postAs(a, CHATS, roomJson("https://github.com/acme/" + repoName())).andExpect(status().isTooManyRequests());
        } finally {
            LocalSupabase.exec("delete from public.conversations where created_by = ? and name = 'x'", a.id());
        }
    }

    // ---- GET /me/repos ----

    @Test
    void myReposComeFromTheGithubLoginOnTheProfileAndShowPublicReposOnly() throws Exception {
        User a = githubUser("someone-real");
        github.answerWith(r -> r.target().startsWith("/users/someone-real/repos")
                ? Res.json("[{\"full_name\":\"someone-real/a\",\"name\":\"a\",\"private\":false,\"description\":\"d\",\"html_url\":\"https://github.com/someone-real/a\",\"stargazers_count\":3,\"archived\":false,\"fork\":false,\"pushed_at\":\"2026-01-01T00:00:00Z\"},"
                        + "{\"full_name\":\"someone-real/secret\",\"name\":\"secret\",\"private\":true,\"html_url\":\"https://github.com/someone-real/secret\"}]")
                : Res.status(404));
        JsonNode d = body(getAs(a, "/api/v1/me/repos").andExpect(status().isOk()));
        assertThat(d.get("data").get("items")).hasSize(1);
        assertThat(d.get("data").get("items").get(0).get("full_name").asString()).isEqualTo("someone-real/a");
        assertThat(d.get("stale").asBoolean()).isFalse();
        assertThat(github.requests.get(0).target()).contains("type=owner");
        // a query parameter cannot name someone else's repos
        getAs(a, "/api/v1/me/repos?login=torvalds").andExpect(status().isOk());
        assertThat(github.requests.stream().anyMatch(q -> q.target().contains("torvalds"))).isFalse();
    }

    @Test
    void aGoogleUserHasNoRepoListAndGithubIsNotAsked() throws Exception {
        JsonNode d = body(getAs(user(), "/api/v1/me/repos").andExpect(status().isOk()));
        assertThat(d.get("data").get("items")).isEmpty();
        assertThat(github.requests).isEmpty();
    }

    @Test
    void myReposWhenGithubIsDownSaysTryLater() throws Exception {
        User a = githubUser("down-user");
        github.answerWith(r -> Res.status(500));
        getAs(a, "/api/v1/me/repos").andExpect(status().isServiceUnavailable());
    }

    @Test
    void loginIsRequired() throws Exception {
        mvc.perform(get("/api/v1/me/repos")).andExpect(status().isUnauthorized());
        mvc.perform(get(CHATS + "/" + UUID.randomUUID() + "/preview")).andExpect(status().isUnauthorized());
    }

    // ---- what a stranger sees ----

    @Test
    void aStrangerSeesOnlyTheRepoNameAndTheirOwnRequestState() throws Exception {
        User admin = user();
        User ann = user();
        UUID room = room(admin);
        send(admin, room, "secret plan").andExpect(status().isCreated());
        JsonNode p = preview(ann, room);
        assertThat(p.propertyNames()).containsExactlyInAnyOrder("id", "type", "repo", "is_member", "request_status");
        assertThat(p.get("is_member").asBoolean()).isFalse();
        assertThat(p.get("request_status").asString()).isEqualTo("none");
        assertThat(p.get("repo").propertyNames()).containsExactlyInAnyOrder("owner", "name", "owner_verified");
        assertThat(p.toString()).doesNotContain("secret plan").doesNotContain(admin.id().toString());
        getAs(ann, CHATS + "/" + room).andExpect(status().isNotFound());
        getAs(ann, CHATS + "/" + room + "/messages").andExpect(status().isNotFound());
        send(ann, room, "hi").andExpect(status().isNotFound());
        assertThat(messageCount(room)).isEqualTo(2); // the "created" notice and the admin's message
    }

    @Test
    void previewDoesNotRevealGroupsOrDirectChatsOrUnknownIds() throws Exception {
        User a = user();
        User b = user();
        UUID direct = startChat(a, b);
        UUID group = UUID.fromString(body(postAs(a, CHATS, json(Map.of("type", "group", "name", "g", "user_ids", List.of(b.id())))).andExpect(status().isCreated())).get("id").asString());
        User c = user();
        for (UUID id : new UUID[] {direct, group, UUID.randomUUID()}) {
            getAs(c, CHATS + "/" + id + "/preview").andExpect(status().isNotFound());
            postAs(c, requests(id), "{}").andExpect(status().isNotFound());
        }
    }

    @Test
    void aMemberGetsThePreviewMarkedAsMember() throws Exception {
        User admin = user();
        assertThat(preview(admin, room(admin)).get("is_member").asBoolean()).isTrue();
    }

    // ---- asking ----

    @Test
    void askingTwiceKeepsOneOpenRequestAndTheAdminIsToldLive() throws Exception {
        User admin = user();
        User ann = user();
        UUID room = room(admin);
        var first = postAs(ann, requests(room), "{}").andExpect(status().isCreated());
        UUID id = UUID.fromString(body(first).get("id").asString());
        assertThat(body(first).get("status").asString()).isEqualTo("pending");
        assertThat(body(postAs(ann, requests(room), "{}").andExpect(status().isOk())).get("id").asString()).isEqualTo(id.toString());
        assertThat(LocalSupabase.count("select count(*) from public.join_requests where conversation_id = ?", room)).isEqualTo(1);
        assertThat(joinEvents).hasSize(1);
        assertThat(joinEvents.get(0).to()).containsExactly(admin.id());
        assertThat(joinEvents.get(0).payload().status()).isEqualTo("pending");
        assertThat(joinEvents.get(0).payload().requestId()).isEqualTo(id);
        JsonNode p = preview(ann, room);
        assertThat(p.get("request_status").asString()).isEqualTo("pending");
        assertThat(p.get("request_id").asString()).isEqualTo(id.toString());
    }

    @Test
    void membersCannotAskAndGetAConflict() throws Exception {
        User admin = user();
        postAs(admin, requests(room(admin)), "{}").andExpect(status().isConflict());
    }

    @Test
    void onlyActiveAdminsSeeAndDecide() throws Exception {
        User admin = user();
        User member = user();
        User ann = user();
        User stranger = user();
        UUID room = room(admin);
        postAs(admin, CHATS + "/" + room + "/members", json(Map.of("user_ids", List.of(member.id())))).andExpect(status().isOk());
        UUID req = ask(ann, room);
        String one = requests(room) + "/" + req;
        getAs(member, requests(room)).andExpect(status().isForbidden());
        patchAs(member, one, json(Map.of("status", "approved"))).andExpect(status().isForbidden());
        for (User u : new User[] {stranger, ann}) {
            getAs(u, requests(room)).andExpect(status().isNotFound());
            patchAs(u, one, json(Map.of("status", "approved"))).andExpect(status().isNotFound());
        }
        assertThat(member(room, ann)).isFalse();
        UUID other = room(stranger); // an admin of another room has no power here
        patchAs(stranger, requests(other) + "/" + req, json(Map.of("status", "approved"))).andExpect(status().isNotFound());
        JsonNode list = body(getAs(admin, requests(room)).andExpect(status().isOk()));
        assertThat(list.get("items")).hasSize(1);
        assertThat(list.get("items").get(0).get("user").get("id").asString()).isEqualTo(ann.id().toString());
        assertThat(list.get("items").get(0).get("status").asString()).isEqualTo("pending");
        patchAs(admin, one, json(Map.of("status", "pending"))).andExpect(status().isBadRequest());
        patchAs(admin, one, json(Map.of("status", "maybe"))).andExpect(status().isBadRequest());
    }

    @Test
    void anAdminWhoLeftCannotDecide() throws Exception {
        User admin = user();
        User second = user();
        User ann = user();
        UUID room = room(admin);
        addAdmin(admin, room, second);
        UUID req = ask(ann, room);
        deleteAs(second, CHATS + "/" + room + "/members/" + second.id()).andExpect(status().isNoContent());
        getAs(second, requests(room)).andExpect(status().isForbidden());
        patchAs(second, requests(room) + "/" + req, json(Map.of("status", "approved"))).andExpect(status().isForbidden());
        assertThat(member(room, ann)).isFalse();
    }

    // ---- deciding ----

    @Test
    void approvingMakesAMemberThroughTheGroupPathWithClosedHistory() throws Exception {
        User admin = user();
        User ann = user();
        UUID room = room(admin, "acme", repoName(), false);
        send(admin, room, "before").andExpect(status().isCreated());
        UUID req = ask(ann, room);
        joinEvents.clear();
        decide(admin, room, req, "approved");
        assertThat(member(room, ann)).isTrue();
        assertThat(LocalSupabase.count("select count(*) from public.conversation_members where conversation_id = ? and user_id = ? and role = 'member'", room, ann.id())).isEqualTo(1);
        send(admin, room, "after").andExpect(status().isCreated());
        assertThat(messages(ann, room).toString()).contains("after").doesNotContain("before");
        String last = LocalSupabase.query("select content from public.messages where conversation_id = ? and kind = 'system' order by seq desc limit 1", room);
        assertThat(last).contains("\"added\"").contains(ann.id().toString());
        assertThat(joinEvents).anySatisfy(e -> {
            assertThat(e.payload().status()).isEqualTo("approved");
            assertThat(e.to()).contains(ann.id(), admin.id());
        });
        assertThat(preview(ann, room).get("is_member").asBoolean()).isTrue();
        assertThat(body(getAs(admin, requests(room)).andExpect(status().isOk())).get("items")).isEmpty();
    }

    @Test
    void approvingWithOpenHistoryShowsTheWholeChat() throws Exception {
        User admin = user();
        User ann = user();
        UUID room = room(admin, "acme", repoName(), true);
        send(admin, room, "old news").andExpect(status().isCreated());
        decide(admin, room, ask(ann, room), "approved");
        assertThat(messages(ann, room).toString()).contains("old news");
    }

    @Test
    void decliningKeepsThemOutAndTheyMayAskAgainOnlyAfterTheWait() throws Exception {
        User admin = user();
        User ann = user();
        UUID room = room(admin);
        UUID req = ask(ann, room);
        joinEvents.clear();
        decide(admin, room, req, "declined");
        assertThat(member(room, ann)).isFalse();
        assertThat(joinEvents).anySatisfy(e -> {
            assertThat(e.payload().status()).isEqualTo("declined");
            assertThat(e.to()).contains(ann.id());
        });
        JsonNode p = preview(ann, room);
        assertThat(p.get("request_status").asString()).isEqualTo("declined");
        assertThat(p.get("can_ask_again_at").asString()).isNotEmpty();
        getAs(ann, CHATS + "/" + room + "/messages").andExpect(status().isNotFound());
        postAs(ann, requests(room), "{}").andExpect(status().isTooManyRequests());
        LocalSupabase.exec("update public.join_requests set decided_at = now() - interval '8 days' where id = ?", req);
        assertThat(preview(ann, room).get("request_status").asString()).isEqualTo("none");
        assertThat(ask(ann, room)).isNotEqualTo(req);
    }

    @Test
    void twoAdminsApprovingAtOnceAddThePersonOnce() throws Exception {
        User admin = user();
        User second = user();
        User ann = user();
        UUID room = room(admin);
        addAdmin(admin, room, second);
        UUID req = ask(ann, room);
        long addsBefore = LocalSupabase.count("select count(*) from public.messages where conversation_id = ? and kind = 'system' and content like '%\"added\"%'", room);
        var pool = Executors.newFixedThreadPool(2);
        var go = new CountDownLatch(1);
        List<Future<Integer>> codes = new ArrayList<>();
        for (User who : new User[] {admin, second}) {
            codes.add(pool.submit(() -> {
                go.await();
                return patchAs(who, requests(room) + "/" + req, json(Map.of("status", "approved"))).andReturn().getResponse().getStatus();
            }));
        }
        go.countDown();
        assertThat(codes.get(0).get()).isEqualTo(200);
        assertThat(codes.get(1).get()).isEqualTo(200);
        pool.shutdown();
        assertThat(LocalSupabase.count("select count(*) from public.messages where conversation_id = ? and kind = 'system' and content like '%\"added\"%'", room)).isEqualTo(addsBefore + 1);
        assertThat(member(room, ann)).isTrue();
    }

    @Test
    void conflictingDecisionsHaveOneWinner() throws Exception {
        User admin = user();
        User second = user();
        User ann = user();
        UUID room = room(admin);
        addAdmin(admin, room, second);
        UUID req = ask(ann, room);
        decide(admin, room, req, "declined");
        patchAs(second, requests(room) + "/" + req, json(Map.of("status", "approved"))).andExpect(status().isConflict());
        decide(second, room, req, "declined"); // the same decision again is harmless
        assertThat(member(room, ann)).isFalse();
    }

    @Test
    void approvingAfterTheyWithdrewFindsNothingAndAddsNobody() throws Exception {
        User admin = user();
        User ann = user();
        UUID room = room(admin);
        UUID req = ask(ann, room);
        joinEvents.clear();
        deleteAs(ann, requests(room) + "/" + req).andExpect(status().isNoContent());
        assertThat(joinEvents).anySatisfy(e -> {
            assertThat(e.payload().status()).isEqualTo("withdrawn");
            assertThat(e.to()).containsExactly(admin.id());
        });
        patchAs(admin, requests(room) + "/" + req, json(Map.of("status", "approved"))).andExpect(status().isNotFound());
        assertThat(member(room, ann)).isFalse();
        assertThat(LocalSupabase.count("select count(*) from public.join_requests where id = ? and status = 'withdrawn'", req)).isEqualTo(1);
        joinEvents.clear();
        deleteAs(ann, requests(room) + "/" + req).andExpect(status().isNoContent()); // again: harmless, and silent
        assertThat(joinEvents).isEmpty();
        assertThat(preview(ann, room).get("request_status").asString()).isEqualTo("none");
        ask(ann, room); // may ask again at once
    }

    @Test
    void onlyTheRequesterCanWithdrawAndNotAfterADecision() throws Exception {
        User admin = user();
        User ann = user();
        User other = user();
        UUID room = room(admin);
        UUID req = ask(ann, room);
        deleteAs(other, requests(room) + "/" + req).andExpect(status().isNoContent()); // nothing of theirs to take back
        deleteAs(admin, requests(room) + "/" + req).andExpect(status().isNoContent());
        assertThat(preview(ann, room).get("request_status").asString()).isEqualTo("pending");
        decide(admin, room, req, "declined");
        deleteAs(ann, requests(room) + "/" + req).andExpect(status().isConflict());
        assertThat(preview(ann, room).get("request_status").asString()).isEqualTo("declined");
    }

    @Test
    void approvingSomeoneAlreadyAddedByHandJustClosesTheRequest() throws Exception {
        User admin = user();
        User ann = user();
        UUID room = room(admin);
        UUID req = ask(ann, room);
        postAs(admin, CHATS + "/" + room + "/members", json(Map.of("user_ids", List.of(ann.id())))).andExpect(status().isOk());
        long before = messageCount(room);
        decide(admin, room, req, "approved");
        assertThat(messageCount(room)).isEqualTo(before);
        assertThat(LocalSupabase.count("select count(*) from public.join_requests where id = ? and status = 'approved'", req)).isEqualTo(1);
    }

    @Test
    void aRemovedMemberIsAStrangerAgainAndMayAsk() throws Exception {
        User admin = user();
        User ann = user();
        UUID room = room(admin);
        decide(admin, room, ask(ann, room), "approved");
        deleteAs(admin, CHATS + "/" + room + "/members/" + ann.id()).andExpect(status().isNoContent());
        assertThat(preview(ann, room).get("is_member").asBoolean()).isFalse();
        decide(admin, room, ask(ann, room), "approved");
        assertThat(member(room, ann)).isTrue();
    }

    @Test
    void aFullRoomLeavesTheRequestWaiting() throws Exception {
        User admin = user();
        User ann = user();
        UUID room = room(admin);
        UUID req = ask(ann, room);
        for (int i = 1; i < GroupService.MAX_MEMBERS; i++) {
            UUID p = users.createProfileOnly("fill-" + UUID.randomUUID().toString().substring(0, 8), "F");
            LocalSupabase.exec("insert into public.conversation_members (conversation_id, user_id) values (?, ?)", room, p);
        }
        patchAs(admin, requests(room) + "/" + req, json(Map.of("status", "approved"))).andExpect(status().isConflict());
        assertThat(LocalSupabase.count("select count(*) from public.join_requests where id = ? and status = 'pending'", req)).isEqualTo(1);
    }

    // ---- spam ----

    @Test
    void openRequestsPerPersonAreLimitedAndFreeAgainWhenDecided() throws Exception {
        User ann = user();
        User[] admins = {user(), user(), user()};
        UUID first = null;
        UUID firstReq = null;
        for (int i = 0; i < RepoRoomService.OPEN_REQUESTS; i++) {
            UUID r = room(admins[i % 3]);
            UUID q = ask(ann, r);
            if (i == 0) {
                first = r;
                firstReq = q;
            }
        }
        UUID extra = room(admins[1]);
        postAs(ann, requests(extra), "{}").andExpect(status().isTooManyRequests());
        decide(admins[0], first, firstReq, "declined");
        ask(ann, extra);
    }

    @Test
    void requestsPerDayAreLimitedEvenWhenWithdrawnOrDecided() throws Exception {
        User ann = user();
        UUID room = room(user());
        for (int i = 0; i < RepoRoomService.REQUESTS_PER_DAY; i++) {
            LocalSupabase.exec("insert into public.join_requests (conversation_id, user_id, status, created_at, decided_at) values (?, ?, 'approved', now() - interval '1 hour', now())", room, ann.id());
        }
        postAs(ann, requests(room), "{}").andExpect(status().isTooManyRequests());
        LocalSupabase.exec("update public.join_requests set created_at = now() - interval '2 days' where user_id = ?", ann.id());
        ask(ann, room);
    }

    @Test
    void askingAndWithdrawingInALoopHitsTheDailyLimit() throws Exception {
        User ann = user();
        UUID room = room(user());
        for (int i = 0; i < RepoRoomService.REQUESTS_PER_DAY; i++) {
            deleteAs(ann, requests(room) + "/" + ask(ann, room)).andExpect(status().isNoContent());
        }
        postAs(ann, requests(room), "{}").andExpect(status().isTooManyRequests());
        assertThat(LocalSupabase.count("select count(*) from public.join_requests where user_id = ? and status = 'withdrawn'", ann.id())).isEqualTo(RepoRoomService.REQUESTS_PER_DAY);
    }

    @Test
    void aRoomCannotBeFloodedWithRequests() throws Exception {
        UUID room = room(user());
        for (int i = 0; i < RepoRoomService.PENDING_PER_ROOM; i++) {
            UUID p = users.createProfileOnly("fl-" + UUID.randomUUID().toString().substring(0, 8), "F");
            LocalSupabase.exec("insert into public.join_requests (conversation_id, user_id) values (?, ?)", room, p);
        }
        postAs(user(), requests(room), "{}").andExpect(status().isTooManyRequests());
    }

    // ---- the repo changes later ----

    @Test
    void theRoomKeepsWorkingAsAChatWhenItsRepoTurnsPrivate() throws Exception {
        User admin = user();
        User ann = user();
        String name = repoName();
        UUID room = room(admin, "acme", name, false);
        decide(admin, room, ask(ann, room), "approved");
        github.answerWith(r -> Res.json(repoJson("acme/" + name, true)));
        github.requests.clear();
        send(ann, room, "still here").andExpect(status().isCreated());
        assertThat(messages(admin, room).toString()).contains("still here");
        assertThat(preview(ann, room).get("repo").get("name").asString()).isEqualTo(name);
        ask(user(), room); // requests do not need the repo either
        assertThat(github.requests).isEmpty(); // the chat, preview and requests never call GitHub
    }

    @Test
    void theRoomListsAndMessagesLikeAGroup() throws Exception {
        User admin = user();
        UUID room = room(admin);
        send(admin, room, "hello").andExpect(status().isCreated());
        JsonNode list = body(getAs(admin, CHATS).andExpect(status().isOk()));
        assertThat(list.get(0).get("id").asString()).isEqualTo(room.toString());
        assertThat(list.get(0).get("type").asString()).isEqualTo("repo");
    }
}
