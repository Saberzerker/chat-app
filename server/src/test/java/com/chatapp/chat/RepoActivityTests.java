package com.chatapp.chat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.support.FakeGitHub;
import com.chatapp.support.FakeGitHub.Res;
import com.chatapp.support.LocalSupabase;
import com.chatapp.support.SupabaseTestUsers.User;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Import;
import org.springframework.context.event.EventListener;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import tools.jackson.databind.JsonNode;

/** Repo activity against a stand-in GitHub that answers like the real one, ETags and all. Needs the local Supabase. */
@Import(RepoActivityTests.Listener.class)
class RepoActivityTests extends ChatTestBase {

    static final FakeGitHub github = new FakeGitHub();
    static final List<RepoActivityChanged> activityEvents = new CopyOnWriteArrayList<>();
    static final String CHATS = "/api/v1/conversations";

    @TestConfiguration
    static class Listener {
        @EventListener
        void on(RepoActivityChanged e) {
            activityEvents.add(e);
        }
    }

    /** What the stand-in says about one repo. A list's ETag is a hash of its text, and a matching If-None-Match gets a 304. */
    static class Repo {
        volatile boolean isPrivate;
        volatile int metaStatus = 200;
        volatile String pulls = "[]", issues = "[]", branches = "[{\"name\":\"main\"}]", runs = "{\"workflow_runs\":[]}", releases = "[]";
    }

    static final Map<String, Repo> repos = new ConcurrentHashMap<>();

    @DynamicPropertySource
    static void githubProps(DynamicPropertyRegistry r) {
        r.add("github.api-url", github::url);
        r.add("repo-activity.refresh-seconds", () -> "60");
    }

    @Autowired
    com.chatapp.github.GitHubClient client;
    @Autowired
    RepoActivityService service;

    @BeforeEach
    void fakeGithub() {
        github.reset();
        client.clearWait();
        activityEvents.clear();
        github.answerWith(r -> {
            String[] p = r.target().split("[?]")[0].split("/"); // "", "repos", owner, repo, rest...
            Repo repo = p.length >= 4 && p[1].equals("repos") ? repos.get((p[2] + "/" + p[3]).toLowerCase()) : null;
            if (repo == null) {
                return Res.status(404);
            }
            if (p.length == 4) {
                return repo.metaStatus != 200 ? Res.status(repo.metaStatus) : tagged(r, "{\"full_name\":\"" + p[2] + "/" + p[3] + "\",\"private\":" + repo.isPrivate + ",\"visibility\":\""
                        + (repo.isPrivate ? "private" : "public") + "\",\"default_branch\":\"main\",\"pushed_at\":\"2026-01-01T00:00:00Z\"}");
            }
            return switch (p[4]) {
                case "pulls" -> tagged(r, repo.pulls);
                case "issues" -> tagged(r, repo.issues);
                case "branches" -> tagged(r, repo.branches);
                case "actions" -> tagged(r, repo.runs);
                case "releases" -> tagged(r, repo.releases);
                default -> Res.status(404);
            };
        });
    }

    static Res tagged(FakeGitHub.Req r, String body) {
        String etag = "\"" + body.hashCode() + "\"";
        return etag.equals(r.headers().get("if-none-match")) ? Res.status(304) : Res.json(body, "ETag", etag);
    }

    // ---- helpers ----

    static String ago(long minutes) {
        return Instant.now().minus(minutes, ChronoUnit.MINUTES).truncatedTo(ChronoUnit.SECONDS).toString();
    }

    static String pr(int n, String title, String mergedAt) {
        return "{\"number\":" + n + ",\"title\":" + q(title) + ",\"state\":\"" + (mergedAt == null ? "open" : "closed") + "\",\"created_at\":\"" + ago(300) + "\",\"closed_at\":"
                + (mergedAt == null ? "null" : q(mergedAt)) + ",\"merged_at\":" + (mergedAt == null ? "null" : q(mergedAt)) + ",\"user\":{\"login\":\"dev" + n + "\"}}";
    }

    static String issue(int n, String title) {
        return "{\"number\":" + n + ",\"title\":" + q(title) + ",\"state\":\"open\",\"created_at\":\"" + ago(200) + "\",\"closed_at\":null,\"user\":{\"login\":\"rep\"}}";
    }

    static String run(long id, String conclusion) {
        return "{\"id\":" + id + ",\"name\":\"CI\",\"display_title\":\"Build " + id + "\",\"conclusion\":\"" + conclusion + "\",\"run_attempt\":1,\"updated_at\":\"" + ago(30) + "\",\"actor\":{\"login\":\"ci\"}}";
    }

    static String release(int id, String tag) {
        return "{\"id\":" + id + ",\"tag_name\":\"" + tag + "\",\"name\":\"Version " + tag + "\",\"draft\":false,\"published_at\":\"" + ago(10) + "\",\"author\":{\"login\":\"boss\"}}";
    }

    static String q(String s) {
        return LocalSupabase.JSON.writeValueAsString(s);
    }

    /** A new public repo with a room made for it. */
    record Room(User admin, UUID id, Repo repo, String name) {}

    Room room() throws Exception {
        User admin = user();
        String name = "r" + UUID.randomUUID().toString().substring(0, 8);
        Repo repo = new Repo();
        repos.put(("acme/" + name).toLowerCase(), repo);
        var r = postAs(admin, CHATS, json(Map.of("type", "repo", "repo_url", "https://github.com/acme/" + name, "history_open", false)));
        return new Room(admin, UUID.fromString(body(r.andExpect(status().isCreated())).get("id").asString()), repo, name);
    }

    JsonNode refresh(User u, Room room) throws Exception {
        return body(postAs(u, CHATS + "/" + room.id() + "/refresh", "").andExpect(status().isOk()));
    }

    /** Lets the next refresh through (it is allowed once a minute) and the job treat the room as due. */
    static void due(Room room) {
        LocalSupabase.exec("update public.repo_rooms set last_checked_at = now() - interval '10 minutes' where conversation_id = ?", room.id());
    }

    JsonNode activity(User u, Room room, String query) throws Exception {
        return body(getAs(u, CHATS + "/" + room.id() + "/activity" + query).andExpect(status().isOk()));
    }

    /** Calls to GitHub about this room's repo (the job may be checking other tests' rooms meanwhile). */
    static long asked(Room room) {
        return github.requests.stream().filter(r -> r.target().startsWith("/repos/acme/" + room.name())).count();
    }

    static long posts(Room room) {
        return LocalSupabase.count("select count(*) from public.messages where conversation_id = ? and kind = 'system' and content like '%repo_activity%'", room.id());
    }

    static long rows(Room room) {
        return LocalSupabase.count("select count(*) from public.repo_activity where conversation_id = ?", room.id());
    }

    /** The first check, with some history already on the repo. */
    Room baselined() throws Exception {
        Room room = room();
        room.repo().pulls = "[" + pr(1, "Old merged", ago(900)) + "," + pr(2, "Open one", null) + "]";
        room.repo().issues = "[" + issue(3, "Old issue") + "]";
        room.repo().runs = "{\"workflow_runs\":[" + run(10, "failure") + "]}";
        room.repo().releases = "[" + release(7, "v1") + "]";
        room.repo().branches = "[{\"name\":\"main\"},{\"name\":\"dev\"}]";
        assertThat(refresh(room.admin(), room).get("refreshed").asBoolean()).isTrue();
        return room;
    }

    // ---- first check ----

    @Test
    void theFirstCheckRecordsWhatIsThereAndPostsNothingToTheChat() throws Exception {
        Room room = baselined();
        assertThat(posts(room)).isZero();
        JsonNode a = activity(room.admin(), room, "");
        List<String> kinds = new ArrayList<>();
        a.get("items").forEach(i -> kinds.add(i.get("kind").asString() + ":" + i.get("action").asString()));
        assertThat(kinds).contains("pr:opened", "pr:merged", "issue:opened", "build:failure", "release:published").doesNotContain("branch:existing", "branch:created");
        assertThat(a.get("unavailable").asBoolean()).isFalse();
        assertThat(activityEvents).isEmpty(); // the first check tells nobody live either
    }

    // ---- later checks ----

    @Test
    void mergedPrFailedBuildAndReleasePostToTheChatEverythingElseOnlyShowsInTheTab() throws Exception {
        Room room = baselined();
        long before = posts(room);
        room.repo().pulls = "[" + pr(5, "Fix login", ago(5)) + "," + pr(6, "Still open", null) + "," + pr(1, "Old merged", ago(900)) + "," + pr(2, "Open one", null) + "]";
        room.repo().issues = "[" + issue(9, "New issue") + "," + issue(3, "Old issue") + "]";
        room.repo().runs = "{\"workflow_runs\":[" + run(12, "failure") + "," + run(11, "success") + "," + run(10, "failure") + "]}";
        room.repo().releases = "[" + release(8, "v2") + "," + release(7, "v1") + "]";
        room.repo().branches = "[{\"name\":\"main\"},{\"name\":\"dev\"},{\"name\":\"feature/new\"}]";
        due(room);
        activityEvents.clear();
        assertThat(refresh(room.admin(), room).get("new_events").asInt()).isEqualTo(8); // pr 5 opened+merged, pr 6, issue 9, builds 12+11, release 8, branch
        assertThat(posts(room) - before).isEqualTo(3);
        JsonNode last = LocalSupabase.JSON.readTree(LocalSupabase.query("select content from public.messages where conversation_id = ? and content like '%release%' order by seq desc limit 1", room.id()));
        assertThat(last.get("event").asString()).isEqualTo("repo_activity");
        assertThat(last.get("kind").asString()).isEqualTo("release");
        assertThat(LocalSupabase.count("select count(*) from public.messages where conversation_id = ? and kind = 'system' and content like '%repo_activity%' and content like '%\"failure\"%'", room.id())).isEqualTo(1);
        assertThat(activity(room.admin(), room, "?kind=branch").get("items")).hasSize(1);
        // Members hear about it live, once, with the new rows.
        assertThat(activityEvents).hasSize(1);
        assertThat(activityEvents.get(0).to()).containsExactly(UUID.fromString(room.admin().id().toString()));
        assertThat(activityEvents.get(0).payload().items()).hasSize(8);
    }

    @Test
    void checkingAgainWithNothingNewStoresAndPostsNothingAndAsksGitHubConditionally() throws Exception {
        Room room = baselined();
        due(room);
        long rows = rows(room), posts = posts(room);
        github.requests.clear();
        assertThat(refresh(room.admin(), room).get("new_events").asInt()).isZero();
        assertThat(rows(room)).isEqualTo(rows);
        assertThat(posts(room)).isEqualTo(posts);
        // Six calls, and every one of them was conditional.
        assertThat(github.requests).hasSize(6).allSatisfy(r -> assertThat(r.headers()).containsKey("if-none-match"));
    }

    @Test
    void eightChecksAtOnceMakeOneRowAndOnePost() throws Exception {
        Room room = baselined();
        room.repo().releases = "[" + release(8, "v2") + "," + release(7, "v1") + "]";
        due(room);
        var pool = Executors.newFixedThreadPool(8);
        try {
            CountDownLatch go = new CountDownLatch(1);
            List<Future<JsonNode>> all = new ArrayList<>();
            for (int i = 0; i < 8; i++) {
                all.add(pool.submit(() -> {
                    go.await();
                    return refresh(room.admin(), room);
                }));
            }
            go.countDown();
            int checked = 0;
            for (Future<JsonNode> f : all) {
                checked += f.get().get("refreshed").asBoolean() ? 1 : 0;
            }
            assertThat(checked).isEqualTo(1); // the others saw a check already running, or one that just ended
        } finally {
            pool.shutdownNow();
        }
        assertThat(LocalSupabase.count("select count(*) from public.repo_activity where conversation_id = ? and github_id = 'release:8'", room.id())).isEqualTo(1);
        assertThat(posts(room)).isEqualTo(1);
    }

    @Test
    void evenIfTheLeaseIsLostAnotherCheckCannotDuplicateAnything() throws Exception {
        Room room = baselined();
        room.repo().releases = "[" + release(8, "v2") + "]";
        // A check whose server died: its lease ran out, and the repo's list is still unseen. Two jobs then check.
        LocalSupabase.exec("update public.repo_rooms set checking_until = now() - interval '1 second', last_checked_at = now() - interval '10 minutes' where conversation_id = ?", room.id());
        service.tick();
        LocalSupabase.exec("update public.repo_rooms set last_checked_at = now() - interval '10 minutes', etags = '{}' where conversation_id = ?", room.id()); // forgets the ETags: sees it all again
        service.tick();
        assertThat(LocalSupabase.count("select count(*) from public.repo_activity where conversation_id = ? and github_id = 'release:8'", room.id())).isEqualTo(1);
        assertThat(posts(room)).isEqualTo(1);
    }

    @Test
    void aCheckInProgressIsLeftAloneUntilItsLeaseRunsOut() throws Exception {
        Room room = baselined();
        room.repo().releases = "[" + release(8, "v2") + "]";
        LocalSupabase.exec("update public.repo_rooms set checking_until = now() + interval '60 seconds', last_checked_at = now() - interval '10 minutes' where conversation_id = ?", room.id());
        github.requests.clear();
        service.tick();
        assertThat(github.requests).isEmpty();
        assertThat(posts(room)).isZero();
        LocalSupabase.exec("update public.repo_rooms set checking_until = now() - interval '1 second' where conversation_id = ?", room.id()); // the server that held it died
        service.tick();
        assertThat(posts(room)).isEqualTo(1);
    }

    @Test
    void anOldPullRequestTouchedAgainDoesNotPostAndALongGapPostsOnlyTheNewestFive() throws Exception {
        Room room = baselined();
        StringBuilder many = new StringBuilder("[" + pr(100, "Ancient", ago(60 * 24 * 40)));
        for (int i = 0; i < 8; i++) {
            many.append(",").append(pr(200 + i, "Merged " + i, ago(10 + i)));
        }
        room.repo().pulls = many + "]";
        due(room);
        refresh(room.admin(), room);
        assertThat(posts(room)).isEqualTo(5);
        assertThat(LocalSupabase.count("select count(*) from public.repo_activity where conversation_id = ? and github_id = 'pr:100:merged'", room.id())).isEqualTo(1); // saved, not posted
        assertThat(LocalSupabase.count("select count(*) from public.messages where conversation_id = ? and content like '%Ancient%'", room.id())).isZero();
        // The five newest (smallest ages) were posted, oldest first.
        assertThat(LocalSupabase.query("select content from public.messages where conversation_id = ? and content like '%repo_activity%' order by seq desc limit 1", room.id())).contains("Merged 0");
    }

    // ---- who may do what ----

    @Test
    void onlyMembersSeeActivityOrRefresh() throws Exception {
        Room room = baselined();
        User stranger = user();
        getAs(stranger, CHATS + "/" + room.id() + "/activity").andExpect(status().isNotFound());
        postAs(stranger, CHATS + "/" + room.id() + "/refresh", "").andExpect(status().isNotFound());
        // A member who left is a stranger too.
        User b = user();
        postAs(room.admin(), CHATS + "/" + room.id() + "/members", json(Map.of("user_ids", List.of(b.id())))).andExpect(status().isOk());
        getAs(b, CHATS + "/" + room.id() + "/activity").andExpect(status().isOk());
        deleteAs(room.admin(), CHATS + "/" + room.id() + "/members/" + b.id()).andExpect(status().isNoContent());
        getAs(b, CHATS + "/" + room.id() + "/activity").andExpect(status().isNotFound());
        // And a chat that is not a repo room has no activity.
        UUID direct = startChat(room.admin(), stranger);
        getAs(room.admin(), CHATS + "/" + direct + "/activity").andExpect(status().isNotFound());
        getAs(room.admin(), CHATS + "/" + UUID.randomUUID() + "/activity").andExpect(status().isNotFound());
    }

    @Test
    void theTabIsPagedNewestFirstAndRejectsBadInput() throws Exception {
        Room room = room();
        StringBuilder many = new StringBuilder("[");
        for (int i = 1; i <= 12; i++) {
            many.append(i > 1 ? "," : "").append(pr(i, "PR " + i, null));
        }
        room.repo().pulls = many + "]";
        refresh(room.admin(), room);
        JsonNode first = activity(room.admin(), room, "?limit=10");
        assertThat(first.get("items")).hasSize(10);
        assertThat(first.get("next_before").isString()).isTrue();
        JsonNode second = activity(room.admin(), room, "?limit=10&before=" + first.get("next_before").asString());
        assertThat(second.get("items")).hasSize(2);
        assertThat(second.get("next_before").isNull()).isTrue();
        List<Long> ids = new ArrayList<>();
        first.get("items").forEach(i -> ids.add(i.get("id").asLong()));
        second.get("items").forEach(i -> ids.add(i.get("id").asLong()));
        assertThat(ids).doesNotHaveDuplicates().hasSize(12);
        getAs(room.admin(), CHATS + "/" + room.id() + "/activity?limit=0").andExpect(status().isBadRequest());
        getAs(room.admin(), CHATS + "/" + room.id() + "/activity?limit=51").andExpect(status().isBadRequest());
        getAs(room.admin(), CHATS + "/" + room.id() + "/activity?kind=nope").andExpect(status().isBadRequest());
        getAs(room.admin(), CHATS + "/" + room.id() + "/activity?before=junk").andExpect(status().isBadRequest());
    }

    // ---- GitHub's limits ----

    @Test
    void aRefreshIsAllowedOncePerMinutePerRoomAndTheSecondAsksGitHubNothing() throws Exception {
        Room room = baselined();
        github.requests.clear();
        JsonNode again = refresh(room.admin(), room);
        assertThat(again.get("refreshed").asBoolean()).isFalse();
        assertThat(again.get("retry_after_seconds").asInt()).isBetween(1, 60);
        assertThat(github.requests).isEmpty();
    }

    @Test
    void refreshesCountAgainstTheUsersGitHubBudget() throws Exception {
        User u = user();
        List<Room> mine = new ArrayList<>();
        for (int i = 0; i < 4; i++) {
            String name = "r" + UUID.randomUUID().toString().substring(0, 8);
            repos.put(("acme/" + name).toLowerCase(), new Repo());
            UUID id = UUID.fromString(body(postAs(u, CHATS, json(Map.of("type", "repo", "repo_url", "https://github.com/acme/" + name))).andExpect(status().isCreated())).get("id").asString());
            mine.add(new Room(u, id, repos.get(("acme/" + name).toLowerCase()), name));
        }
        // Budget is 20 calls a minute: making 4 rooms used 4, a refresh costs 6, so two go through and the third is told to slow down.
        for (int i = 0; i < 2; i++) {
            assertThat(refresh(u, mine.get(i)).get("refreshed").asBoolean()).isTrue();
        }
        github.requests.clear();
        postAs(u, CHATS + "/" + mine.get(3).id() + "/refresh", "").andExpect(status().isTooManyRequests()).andExpect(header().exists("Retry-After"));
        assertThat(asked(mine.get(3))).isZero();
        // The room itself is unharmed: the job (not the user) still checks it.
        due(mine.get(3));
        service.tick();
        assertThat(LocalSupabase.count("select count(*) from public.repo_rooms where conversation_id = ? and baselined_at is not null", mine.get(3).id())).isEqualTo(1);
    }

    @Test
    void whenGitHubSaysWaitEveryRoomWaitsWithoutBeingAsked() throws Exception {
        Room a = baselined(), b = baselined();
        due(a);
        due(b);
        github.answerWith(r -> Res.status(403, "x-ratelimit-remaining", "0", "x-ratelimit-reset", String.valueOf(Instant.now().getEpochSecond() + 600)));
        postAs(a.admin(), CHATS + "/" + a.id() + "/refresh", "").andExpect(status().isServiceUnavailable()).andExpect(header().exists("Retry-After"));
        long asked = github.requests.size();
        postAs(b.admin(), CHATS + "/" + b.id() + "/refresh", "").andExpect(status().isServiceUnavailable());
        service.tick();
        assertThat(github.requests).hasSize((int) asked); // nobody called GitHub again
        // What was saved is still there for members.
        assertThat(activity(a.admin(), a, "").get("items").size()).isGreaterThan(0);
    }

    @Test
    void whenGitHubIsDownTheTabStillWorksAndNothingIsLost() throws Exception {
        Room room = baselined();
        due(room);
        long rows = rows(room);
        github.answerWith(r -> Res.status(502));
        postAs(room.admin(), CHATS + "/" + room.id() + "/refresh", "").andExpect(status().isServiceUnavailable()).andExpect(header().exists("Retry-After"));
        assertThat(rows(room)).isEqualTo(rows);
        assertThat(activity(room.admin(), room, "").get("items").size()).isGreaterThan(0);
        // The lease is released, so a later check works.
        client.clearWait();
        github.reset();
        fakeGithub();
        room.repo().releases = "[" + release(8, "v2") + "," + release(7, "v1") + "]";
        due(room);
        assertThat(refresh(room.admin(), room).get("new_events").asInt()).isEqualTo(1);
    }

    // ---- a repo that goes away ----

    @Test
    void aRepoThatGoesPrivateStopsBeingCheckedButTheRoomAndItsHistoryStay() throws Exception {
        Room room = baselined();
        long shown = activity(room.admin(), room, "").get("items").size();
        room.repo().isPrivate = true;
        due(room);
        JsonNode r = refresh(room.admin(), room);
        assertThat(r.get("unavailable").asBoolean()).isTrue();
        github.requests.clear();
        due(room);
        service.tick();
        assertThat(refresh(room.admin(), room).get("unavailable").asBoolean()).isTrue();
        assertThat(asked(room)).isZero();
        JsonNode a = activity(room.admin(), room, "");
        assertThat(a.get("unavailable").asBoolean()).isTrue();
        assertThat(a.get("items")).hasSize((int) shown);
        send(room.admin(), room.id(), "still chatting").andExpect(status().isCreated());
    }

    @Test
    void aRepoThatIsDeletedStopsBeingCheckedToo() throws Exception {
        Room room = baselined();
        room.repo().metaStatus = 404;
        due(room);
        assertThat(refresh(room.admin(), room).get("unavailable").asBoolean()).isTrue();
        github.requests.clear();
        due(room);
        service.tick();
        assertThat(asked(room)).isZero();
    }

    // ---- who gets checked and when ----

    @Test
    void theJobChecksActiveRoomsOftenIdleRoomsRarelyAndLongUnusedRoomsNever() throws Exception {
        Room active = baselined(), idle = baselined(), idleRecent = baselined(), dormant = baselined(), fresh = room();
        LocalSupabase.exec("update public.repo_rooms set last_checked_at = now() - interval '4 minutes', last_viewed_at = now() where conversation_id = ?", active.id());
        LocalSupabase.exec("update public.repo_rooms set last_checked_at = now() - interval '40 minutes', last_viewed_at = now() - interval '3 days' where conversation_id = ?", idle.id());
        LocalSupabase.exec("update public.repo_rooms set last_checked_at = now() - interval '10 minutes', last_viewed_at = now() - interval '3 days' where conversation_id = ?", idleRecent.id());
        LocalSupabase.exec("update public.repo_rooms set last_checked_at = now() - interval '2 days', last_viewed_at = now() - interval '30 days' where conversation_id = ?", dormant.id());
        LocalSupabase.exec("update public.messages set created_at = now() - interval '30 days' where conversation_id = ?", dormant.id());
        List<UUID> due = service.due();
        assertThat(due).contains(active.id(), idle.id(), fresh.id()).doesNotContain(idleRecent.id(), dormant.id());
        // Someone talking in the room makes it active again, without opening the tab.
        send(dormant.admin(), dormant.id(), "anyone here?").andExpect(status().isCreated());
        assertThat(service.due()).contains(dormant.id());
    }

    @Test
    void theJobSpreadsRoomsOverRoundsInsteadOfCheckingAllOfThemAtOnce() throws Exception {
        List<Room> rooms = new ArrayList<>();
        for (int i = 0; i < 8; i++) {
            rooms.add(room());
        }
        assertThat(service.due().size()).isLessThanOrEqualTo(5); // roomsPerTick
    }

    // ---- text from GitHub is data ----

    @Test
    void titlesBranchesAndActorsAreStoredAndReturnedAsPlainTextWithControlCharactersRemoved() throws Exception {
        Room room = baselined();
        String evil = "<img src=x onerror=alert(1)>\\u0000 \\u202e\\ud83d\\ude00 " + "x".repeat(600);
        room.repo().pulls = "[{\"number\":50,\"title\":\"" + evil + "\",\"state\":\"closed\",\"created_at\":\"" + ago(5) + "\",\"closed_at\":\"" + ago(4) + "\",\"merged_at\":\"" + ago(4)
                + "\",\"user\":{\"login\":\"<script>\\u0000\"}}]";
        room.repo().branches = "[{\"name\":\"main\"},{\"name\":\"<b>bold</b>\\u0000\"}]";
        due(room);
        refresh(room.admin(), room);
        JsonNode pr = null;
        for (JsonNode i : activity(room.admin(), room, "?kind=pr").get("items")) {
            if (i.get("action").asString().equals("merged") && i.get("title").asString().contains("<img")) {
                pr = i;
            }
        }
        assertThat(pr).isNotNull();
        assertThat(pr.get("title").asString()).startsWith("<img src=x onerror=alert(1)>").doesNotContain("\u0000").hasSizeLessThanOrEqualTo(300);
        assertThat(pr.get("actor").asString()).isEqualTo("<script>");
        assertThat(activity(room.admin(), room, "?kind=branch").get("items").get(0).get("title").asString()).isEqualTo("<b>bold</b>");
        // The chat post is JSON, so the text cannot break out of it either.
        JsonNode post = LocalSupabase.JSON.readTree(LocalSupabase.query("select content from public.messages where conversation_id = ? and content like '%onerror%' limit 1", room.id()));
        assertThat(post.get("title").asString()).contains("<img");
    }

    // ---- live events in big rooms ----

    @Test
    void aBigRoomIsNotPushedToAndMembersFetchInstead() throws Exception {
        Room room = baselined();
        UUID tag = UUID.randomUUID();
        try {
            GroupTests.bulkMembers(room.id(), GroupService.FANOUT_MAX, tag);
            room.repo().releases = "[" + release(8, "v2") + "]";
            due(room);
            activityEvents.clear();
            refresh(room.admin(), room);
            assertThat(activityEvents).hasSize(1);
            assertThat(activityEvents.get(0).to()).isEmpty();
            assertThat(posts(room)).isEqualTo(1); // the chat post still goes through the normal message path
        } finally {
            LocalSupabase.exec("delete from auth.users where email like ?", "bulk-" + tag + "-%");
        }
    }
}
