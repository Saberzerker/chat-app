package com.chatapp.github;

import static org.assertj.core.api.Assertions.assertThat;

import com.chatapp.support.FakeGitHub;
import com.chatapp.support.FakeGitHub.Res;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.JsonNode;

/** No GITHUB_TOKEN, and every answer is checked with GitHub again each time (freshness 0), unless a test says otherwise. */
@TestPropertySource(properties = {"github.token=", "github.fresh-seconds=0", "github.user-fetches-per-minute=1000"})
class RepoViewerTests extends RepoTestBase {

    private static void publicRepo(String full) {
        github.answerWith(r -> r.target().equals("/repos/" + full) ? Res.json(repo(full, false)) : Res.status(404));
    }

    // ---- which repos may be shown ----

    @Test
    void privateMissingBlockedAndOddAnswersAllLookTheSame() throws Exception {
        String[] answers = {"404", "private", "internal", "no-private-field", "403", "451", "410"};
        String first = null;
        for (String a : answers) {
            github.reset();
            github.answerWith(r -> switch (a) {
                case "private" -> Res.json(repo("o1/" + a, true));
                case "internal" -> Res.json(repo("o1/" + a, false).replace("\"visibility\":\"public\"", "\"visibility\":\"internal\""));
                case "no-private-field" -> Res.json(repo("o1/" + a, false).replace("\"private\":false,", ""));
                default -> Res.status(Integer.parseInt(a));
            });
            MvcResult r = call("/api/v1/repos/o1/" + a);
            assertThat(r.getResponse().getStatus()).as(a).isEqualTo(404);
            String body = r.getResponse().getContentAsString();
            assertThat(body).isEqualTo("{\"code\":\"repo_not_found\"}");
            first = first == null ? body : first;
            assertThat(body).isEqualTo(first);
        }
    }

    @Test
    void aRepoThatTurnsPrivateAfterBeingSavedIsNoLongerShown() throws Exception {
        github.answerWith(r -> r.target().equals("/repos/o2/r") ? Res.json(repo("o2/r", false))
                : r.target().startsWith("/repos/o2/r/contents/a.txt") ? Res.json(file("hello".getBytes())) : Res.status(404));
        assertThat(call("/api/v1/repos/o2/r/file?path=a.txt").getResponse().getStatus()).isEqualTo(200);

        github.answerWith(r -> r.target().equals("/repos/o2/r") ? Res.json(repo("o2/r", true)) : Res.json(file("secret".getBytes())));
        MvcResult gone = call("/api/v1/repos/o2/r/file?path=a.txt");
        assertThat(gone.getResponse().getStatus()).isEqualTo(404);
        assertThat(gone.getResponse().getContentAsString()).doesNotContain("hello").doesNotContain("secret");
        // GitHub going away for a while must not bring the old copy back either.
        github.answerWith(r -> Res.status(500));
        client.clearWait();
        MvcResult later = call("/api/v1/repos/o2/r/file?path=a.txt");
        assertThat(later.getResponse().getStatus()).isEqualTo(503);
        assertThat(later.getResponse().getContentAsString()).doesNotContain("hello");
    }

    @Test
    void aRenamedRepoIsFollowedOnGitHubsOwnHostAndShownUnderItsNewName() throws Exception {
        github.answerWith(r -> switch (r.target()) {
            case "/repos/old/name" -> Res.status(301, "location", github.url() + "/repositories/7");
            case "/repositories/7" -> Res.json(repo("new/name", false));
            case "/repos/new/name/pulls?sort=updated&direction=desc&state=open&per_page=30&page=1" -> Res.json("[]");
            default -> Res.status(404);
        });
        JsonNode j = json(call("/api/v1/repos/old/name/pulls"));
        assertThat(j.path("stale").asBoolean(true)).isFalse();
        assertThat(github.count("/repos/new/name/pulls")).isEqualTo(1);
    }

    @Test
    void aRedirectToAnotherHostIsNotFollowed() throws Exception {
        try (FakeGitHub elsewhere = new FakeGitHub()) {
            elsewhere.answerWith(r -> Res.json(repo("evil/x", false)));
            github.answerWith(r -> Res.status(302, "location", elsewhere.url() + "/repos/evil/x"));
            MvcResult r = call("/api/v1/repos/o3/r");
            assertThat(r.getResponse().getStatus()).isEqualTo(503);
            assertThat(elsewhere.requests).isEmpty();
        }
    }

    // ---- what the user may type ----

    @Test
    void previewAcceptsOnlyRealGithubLinks() throws Exception {
        publicRepo("octo/hello");
        for (String bad : List.of("http://github.com/octo/hello", "https://github.com.evil.com/octo/hello", "https://evil.com/github.com/octo/hello",
                "https://user@github.com/octo/hello", "https://github.com:8443/octo/hello", "https://github.com/octo", "ftp://github.com/octo/hello",
                "https://github.com/octo/he llo", "https://github.com/%2e%2e/hello", "https://gist.github.com/octo/hello", "//github.com/octo/hello", "")) {
            assertThat(call("/api/v1/github/preview?url={u}".replace("{u}", java.net.URLEncoder.encode(bad, StandardCharsets.UTF_8))).getResponse().getStatus())
                    .as(bad).isEqualTo(400);
        }
        assertThat(github.requests).isEmpty();
        JsonNode pr = json(call("/api/v1/github/preview?url=https%3A%2F%2Fgithub.com%2Focto%2Fhello%2Fpull%2F12"));
        assertThat(pr.path("data").path("kind").asString()).isEqualTo("pull");
        assertThat(pr.path("data").path("number").asInt()).isEqualTo(12);
        assertThat(pr.path("data").path("repo").path("full_name").asString()).isEqualTo("octo/hello");
        JsonNode plain = json(call("/api/v1/github/preview?url=https%3A%2F%2Fgithub.com%2Focto%2Fhello.git"));
        assertThat(plain.path("data").path("kind").asString()).isEqualTo("repo");
    }

    @Test
    void namesBranchesAndPathsThatCouldReachElsewhereAreRefusedBeforeGitHubIsAsked() throws Exception {
        publicRepo("octo/hello");
        for (String owner : List.of("-x", "x-", "a.b", "a_b", "a%20b", "a".repeat(40))) {
            assertThat(call("/api/v1/repos/" + owner + "/hello").getResponse().getStatus()).as(owner).isEqualTo(400);
        }
        for (String repo : List.of("a%20b", "a%00", "a".repeat(101))) {
            assertThat(call("/api/v1/repos/octo/" + repo).getResponse().getStatus()).as(repo).isEqualTo(400);
        }
        for (String branch : List.of("a..b", "a%20b", "x:y", "/lead", "end/", "a//b", "@%7Bx%7D", "x.lock", "-x", "a%5Cb", "a~1", "a%5E", "a?", "a*", "a%5B", ".hidden", "a/.b", "a.", "%00", "x".repeat(256))) {
            assertThat(call("/api/v1/repos/octo/hello/files?branch=" + branch).getResponse().getStatus()).as(branch).isEqualTo(400);
        }
        for (String path : List.of("..%2Fx", "a%2F..%2Fb", "%2Fabs", "a%2F%2Fb", "a%5Cb", "a%2F.%2Fb", "", "%00", "a%2F", "x".repeat(1025))) {
            assertThat(call("/api/v1/repos/octo/hello/file?path=" + path).getResponse().getStatus()).as(path).isEqualTo(400);
        }
        assertThat(call("/api/v1/repos/octo/hello/pulls?state=bogus").getResponse().getStatus()).isEqualTo(400);
        assertThat(call("/api/v1/repos/octo/hello/pulls?page=0").getResponse().getStatus()).isEqualTo(400);
        assertThat(call("/api/v1/repos/octo/hello/pulls?page=x").getResponse().getStatus()).isEqualTo(400);
        assertThat(github.requests).isEmpty();
    }

    @Test
    void slashedBranchesAndOddPathsAreEncodedIntoOneAddress() throws Exception {
        github.answerWith(r -> r.target().equals("/repos/octo/hello") ? Res.json(repo("octo/hello", false))
                : r.target().startsWith("/repos/octo/hello/git/trees/") ? Res.json("{\"tree\":[],\"truncated\":false}")
                : Res.json(file("x".getBytes())));
        assertThat(call("/api/v1/repos/octo/hello/files?branch=feature/login").getResponse().getStatus()).isEqualTo(200);
        assertThat(github.count("/repos/octo/hello/git/trees/feature%2Flogin?recursive=1")).isEqualTo(1);
        assertThat(call("/api/v1/repos/octo/hello/file?branch=feature/login&path=dir/a%20b%23%3F%25.txt").getResponse().getStatus()).isEqualTo(200);
        assertThat(github.count("/repos/octo/hello/contents/dir/a%20b%23%3F%25.txt?ref=feature%2Flogin")).isEqualTo(1);
        assertThat(github.requests).allMatch(r -> r.method().equals("GET") && r.target().startsWith("/repos/octo/hello"));
    }

    // ---- GitHub busy, down, or asking us to wait ----

    @Test
    void noTokenMeansNoAuthorizationHeaderAndOverviewFromFourSmallRequests() throws Exception {
        github.answerWith(r -> switch (r.target().replaceAll("\\?.*", "")) {
            case "/repos/octo/ov" -> Res.json(repo("octo/ov", false));
            case "/repos/octo/ov/readme" -> Res.json("{\"name\":\"README.md\",\"path\":\"README.md\",\"type\":\"file\",\"size\":9,\"encoding\":\"base64\",\"content\":\""
                    + java.util.Base64.getEncoder().encodeToString("# <img src=x onerror=alert(1)>".getBytes()) + "\"}");
            case "/repos/octo/ov/branches" -> Res.json("[{\"name\":\"main\"},{\"name\":\"dev/x\"}]", "link", "<https://api.github.com/x?page=2>; rel=\"next\"");
            case "/repos/octo/ov/releases" -> Res.json("[{\"tag_name\":\"v1\",\"name\":\"One\",\"published_at\":\"2026-01-01T00:00:00Z\",\"prerelease\":false,\"draft\":false},{\"tag_name\":\"v2\",\"draft\":true}]");
            default -> Res.status(404);
        });
        MvcResult res = call("/api/v1/repos/octo/ov");
        assertThat(res.getResponse().getContentType()).startsWith("application/json");
        JsonNode j = json(res).path("data");
        assertThat(github.requests).hasSize(4).allMatch(r -> !r.headers().containsKey("authorization"));
        assertThat(github.requests).allMatch(r -> r.headers().get("x-github-api-version").equals("2026-03-10"));
        assertThat(j.path("readme").path("text").asString()).isEqualTo("# <img src=x onerror=alert(1)>");
        assertThat(j.path("readme").path("format").asString()).isEqualTo("markdown");
        assertThat(j.path("branches").size()).isEqualTo(2);
        assertThat(j.path("branches_truncated").asBoolean()).isTrue();
        assertThat(j.path("releases").size()).isEqualTo(1);
        assertThat(j.path("releases").get(0).path("html_url").asString()).isEqualTo("https://github.com/octo/ov/releases/tag/v1");
        assertThat(j.path("repo").path("description").asString()).isEqualTo("<b>hi</b>");
    }

    @Test
    void conditionalRequestsReuseTheSavedCopy() throws Exception {
        github.answerWith(r -> "\"v1\"".equals(r.headers().get("if-none-match")) ? new Res(304, "", java.util.Map.of())
                : Res.json(repo("octo/cond", false), "etag", "\"v1\""));
        JsonNode a = json(call("/api/v1/github/preview?url=https://github.com/octo/cond"));
        JsonNode b = json(call("/api/v1/github/preview?url=https://github.com/octo/cond"));
        assertThat(github.requests).hasSize(2);
        assertThat(github.requests.get(0).headers()).doesNotContainKey("if-none-match");
        assertThat(github.requests.get(1).headers()).containsEntry("if-none-match", "\"v1\"");
        assertThat(b.path("data")).isEqualTo(a.path("data"));
        assertThat(b.path("stale").asBoolean(true)).isFalse();
    }

    @Test
    void gitHubDownGivesTheSavedCopyWithItsAgeOrATryLaterCode() throws Exception {
        publicRepo("octo/saved");
        JsonNode first = json(call("/api/v1/github/preview?url=https://github.com/octo/saved"));
        assertThat(first.path("stale").asBoolean(true)).isFalse();

        github.answerWith(r -> Res.status(500));
        MvcResult down = call("/api/v1/github/preview?url=https://github.com/octo/saved");
        JsonNode j = json(down);
        assertThat(down.getResponse().getStatus()).isEqualTo(200);
        assertThat(j.path("stale").asBoolean()).isTrue();
        assertThat(j.path("age_seconds").asLong(-1)).isGreaterThanOrEqualTo(0);
        assertThat(j.path("fetched_at").asString()).isEqualTo(first.path("fetched_at").asString());
        assertThat(j.path("data")).isEqualTo(first.path("data"));
        // Now GitHub is left alone for a few seconds, but the copy is still served.
        long before = github.requests.size();
        assertThat(json(call("/api/v1/github/preview?url=https://github.com/octo/saved")).path("stale").asBoolean()).isTrue();
        assertThat(github.requests).hasSize((int) before);

        MvcResult none = call("/api/v1/repos/octo/never-seen");
        assertThat(none.getResponse().getStatus()).isEqualTo(503);
        assertThat(none.getResponse().getContentAsString()).contains("\"code\":\"github_unavailable\"");
        assertThat(none.getResponse().getHeader("Retry-After")).isNotNull();
    }

    @Test
    void gitHubSayingWaitStopsAllCalls() throws Exception {
        long reset = System.currentTimeMillis() / 1000 + 30;
        for (Res limit : List.of(Res.status(403, "x-ratelimit-remaining", "0", "x-ratelimit-reset", "" + reset), Res.status(429, "retry-after", "30"),
                new Res(403, "{\"message\":\"You have exceeded a secondary rate limit.\"}", java.util.Map.of()))) {
            github.reset();
            client.clearWait();
            github.answerWith(r -> limit);
            assertThat(call("/api/v1/repos/octo/limited").getResponse().getStatus()).isEqualTo(503);
            assertThat(github.requests).hasSize(1);
            MvcResult again = call("/api/v1/repos/octo/other");
            assertThat(again.getResponse().getStatus()).isEqualTo(503);
            assertThat(Long.parseLong(again.getResponse().getHeader("Retry-After"))).isBetween(1L, 60L);
            assertThat(github.requests).hasSize(1);
        }
    }

    @Test
    void theRemainingCountReachingZeroStopsCallsBeforeGitHubRefuses() throws Exception {
        long reset = System.currentTimeMillis() / 1000 + 30;
        github.answerWith(r -> Res.json(repo("octo/last", false), "x-ratelimit-remaining", "0", "x-ratelimit-reset", "" + reset));
        assertThat(call("/api/v1/github/preview?url=https://github.com/octo/last").getResponse().getStatus()).isEqualTo(200);
        assertThat(call("/api/v1/github/preview?url=https://github.com/octo/last2").getResponse().getStatus()).isEqualTo(503);
        assertThat(github.requests).hasSize(1);
    }

    @Test
    void identicalRequestsInFlightBecomeOneCallToGitHub() throws Exception {
        publicRepo("octo/busy");
        github.delay(400);
        ExecutorService pool = Executors.newFixedThreadPool(6);
        try {
            List<Future<Integer>> results = new ArrayList<>();
            for (int i = 0; i < 6; i++) {
                Callable<Integer> c = () -> call("user-" + Thread.currentThread().getId(), "/api/v1/github/preview?url=https://github.com/octo/busy").getResponse().getStatus();
                results.add(pool.submit(c));
            }
            for (Future<Integer> f : results) {
                assertThat(f.get()).isEqualTo(200);
            }
        } finally {
            pool.shutdown();
        }
        assertThat(github.count("/repos/octo/busy")).isEqualTo(1);
    }

    // ---- what a file looks like ----

    private JsonNode fileAt(String repoName, String body) throws Exception {
        github.answerWith(r -> r.target().equals("/repos/octo/" + repoName) ? Res.json(repo("octo/" + repoName, false)) : Res.json(body));
        return json(call("/api/v1/repos/octo/" + repoName + "/file?path=f")).path("data");
    }

    @Test
    void textBinaryAndBrokenFilesAreToldApart() throws Exception {
        JsonNode text = fileAt("f1", file("<script>alert(1)</script> é".getBytes(StandardCharsets.UTF_8)));
        assertThat(text.path("kind").asString()).isEqualTo("text");
        assertThat(text.path("content").asString()).isEqualTo("<script>alert(1)</script> é");
        assertThat(text.path("truncated").asBoolean()).isFalse();

        assertThat(fileAt("f2", file(new byte[] {'a', 0, 'b'})).path("kind").asString()).isEqualTo("binary");
        JsonNode latin = fileAt("f3", file(new byte[] {'c', 'a', 'f', (byte) 0xE9}));
        assertThat(latin.path("kind").asString()).isEqualTo("binary");
        assertThat(latin.path("content").isNull()).isTrue();
        assertThat(fileAt("f4", file(new byte[0])).path("content").asString("x")).isEmpty();
    }

    @Test
    void aBigFileIsCutAtACharacterBoundaryAndSaysSo() throws Exception {
        byte[] big = ("a" + "é".repeat(200_000)).getBytes(StandardCharsets.UTF_8); // 400 KB, the cut falls inside a character
        JsonNode f = fileAt("f5", file(big));
        assertThat(f.path("kind").asString()).isEqualTo("text");
        assertThat(f.path("truncated").asBoolean()).isTrue();
        assertThat(f.path("size").asLong()).isEqualTo(big.length);
        assertThat(f.path("content").asString().getBytes(StandardCharsets.UTF_8).length).isLessThanOrEqualTo(256 * 1024);
        assertThat(f.path("content").asString()).matches("aé+");
    }

    @Test
    void aFileOverOneMegabyteHasNoContentAndSaysSo() throws Exception {
        JsonNode f = fileAt("f6", "{\"type\":\"file\",\"size\":5000000,\"encoding\":\"none\",\"content\":\"\"}");
        assertThat(f.path("kind").asString()).isEqualTo("too_large");
        assertThat(f.path("truncated").asBoolean()).isTrue();
        assertThat(f.path("content").isNull()).isTrue();
    }

    @Test
    void symlinksSubmodulesAndDirectoriesAreReportedNeverFollowed() throws Exception {
        JsonNode link = fileAt("f7", "{\"type\":\"symlink\",\"size\":9,\"target\":\"../../etc/passwd\"}");
        assertThat(link.path("kind").asString()).isEqualTo("symlink");
        assertThat(link.path("target").asString()).isEqualTo("../../etc/passwd");
        assertThat(github.requests).hasSize(2); // the repo and the link itself; the target was never asked for

        JsonNode sub = fileAt("f8", "{\"type\":\"submodule\",\"submodule_git_url\":\"https://github.com/o/lib.git\"}");
        assertThat(sub.path("kind").asString()).isEqualTo("submodule");
        assertThat(sub.path("submodule_url").asString()).isEqualTo("https://github.com/o/lib.git");
        JsonNode elsewhere = fileAt("f9", "{\"type\":\"submodule\",\"submodule_git_url\":\"http://169.254.169.254/x\"}");
        assertThat(elsewhere.path("submodule_url").isNull()).isTrue();

        assertThat(fileAt("f10", "[{\"name\":\"a\"}]").path("kind").asString()).isEqualTo("directory");
    }

    @Test
    void theFileListMarksSpecialEntriesAndSaysWhenItWasCutShort() throws Exception {
        StringBuilder tree = new StringBuilder("{\"sha\":\"s\",\"tree\":[{\"path\":\"src\",\"mode\":\"040000\",\"type\":\"tree\"},{\"path\":\"l\",\"mode\":\"120000\",\"type\":\"blob\",\"size\":3},"
                + "{\"path\":\"m\",\"mode\":\"160000\",\"type\":\"commit\"},{\"path\":\"a.txt\",\"mode\":\"100644\",\"type\":\"blob\",\"size\":7}],\"truncated\":true}");
        github.answerWith(r -> r.target().equals("/repos/octo/tree") ? Res.json(repo("octo/tree", false)) : Res.json(tree.toString()));
        JsonNode j = json(call("/api/v1/repos/octo/tree/files")).path("data");
        assertThat(j.path("branch").asString()).isEqualTo("main");
        assertThat(j.path("truncated").asBoolean()).isTrue();
        assertThat(j.path("entries").get(0).path("type").asString()).isEqualTo("dir");
        assertThat(j.path("entries").get(1).path("type").asString()).isEqualTo("symlink");
        assertThat(j.path("entries").get(2).path("type").asString()).isEqualTo("submodule");
        assertThat(j.path("entries").get(3).path("size").asInt()).isEqualTo(7);

        StringBuilder many = new StringBuilder("{\"tree\":[");
        for (int i = 0; i < 6000; i++) {
            many.append(i == 0 ? "" : ",").append("{\"path\":\"f").append(i).append("\",\"mode\":\"100644\",\"type\":\"blob\",\"size\":1}");
        }
        many.append("],\"truncated\":false}");
        github.answerWith(r -> r.target().equals("/repos/octo/many") ? Res.json(repo("octo/many", false)) : Res.json(many.toString()));
        JsonNode big = json(call("/api/v1/repos/octo/many/files")).path("data");
        assertThat(big.path("entries").size()).isEqualTo(5000);
        assertThat(big.path("truncated").asBoolean()).isTrue();
    }

    // ---- lists ----

    @Test
    void pullsIssuesAndBuildsAreShapedAsPlainData() throws Exception {
        github.answerWith(r -> {
            String t = r.target();
            if (t.equals("/repos/octo/lists")) {
                return Res.json(repo("octo/lists", false));
            }
            if (t.startsWith("/repos/octo/lists/pulls")) {
                return Res.json("[{\"number\":3,\"title\":\"<i>fix</i>\",\"state\":\"closed\",\"draft\":false,\"merged_at\":\"2026-01-01T00:00:00Z\","
                        + "\"user\":{\"login\":\"ann\",\"avatar_url\":\"https://avatars.githubusercontent.com/u/1\"},\"head\":{\"ref\":\"feature/x\"},\"base\":{\"ref\":\"main\"},"
                        + "\"labels\":[{\"name\":\"bug\",\"color\":\"ff0000\"},{\"name\":\"odd\",\"color\":\"red;x\"}],\"created_at\":\"c\",\"updated_at\":\"u\",\"html_url\":\"javascript:alert(1)\"}]",
                        "link", "<x>; rel=\"next\"");
            }
            if (t.startsWith("/repos/octo/lists/issues")) {
                return Res.json("[{\"number\":4,\"title\":\"t\",\"state\":\"open\",\"user\":{\"login\":\"bo\",\"avatar_url\":\"http://evil/a.png\"},\"labels\":[],\"comments\":2,"
                        + "\"html_url\":\"https://github.com/octo/lists/issues/4\"},{\"number\":5,\"pull_request\":{},\"title\":\"a pr\"}]");
            }
            return Res.json("{\"total_count\":1,\"workflow_runs\":[{\"id\":9,\"name\":\"CI\",\"display_title\":\"msg\",\"status\":\"completed\",\"conclusion\":\"failure\","
                    + "\"head_branch\":\"main\",\"event\":\"push\",\"run_number\":12,\"created_at\":\"c\",\"updated_at\":\"u\"}]}");
        });
        JsonNode pulls = json(call("/api/v1/repos/octo/lists/pulls?state=all&page=2")).path("data");
        assertThat(github.count("/repos/octo/lists/pulls?sort=updated&direction=desc&state=all&per_page=30&page=2")).isEqualTo(1);
        assertThat(pulls.path("has_more").asBoolean()).isTrue();
        assertThat(pulls.path("page").asInt()).isEqualTo(2);
        JsonNode p = pulls.path("items").get(0);
        assertThat(p.path("title").asString()).isEqualTo("<i>fix</i>");
        assertThat(p.path("merged").asBoolean()).isTrue();
        assertThat(p.path("head_branch").asString()).isEqualTo("feature/x");
        assertThat(p.path("html_url").asString()).isEqualTo("https://github.com/octo/lists/pull/3");
        assertThat(p.path("labels").get(1).path("color").isNull()).isTrue();

        JsonNode issues = json(call("/api/v1/repos/octo/lists/issues")).path("data");
        assertThat(issues.path("items").size()).isEqualTo(1);
        assertThat(issues.path("items").get(0).path("avatar_url").isNull()).isTrue();
        assertThat(issues.path("has_more").asBoolean()).isFalse();

        JsonNode builds = json(call("/api/v1/repos/octo/lists/builds")).path("data");
        assertThat(builds.path("items").get(0).path("conclusion").asString()).isEqualTo("failure");
        assertThat(builds.path("items").get(0).path("html_url").asString()).isEqualTo("https://github.com/octo/lists/actions/runs/9");
        assertThat(github.count("/repos/octo/lists/actions/runs?per_page=30&page=1")).isEqualTo(1);
    }

    @Test
    void aLoginIsRequired() throws Exception {
        assertThat(mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/api/v1/repos/octo/hello")).andReturn()
                .getResponse().getStatus()).isEqualTo(401);
        assertThat(github.requests).isEmpty();
    }
}
