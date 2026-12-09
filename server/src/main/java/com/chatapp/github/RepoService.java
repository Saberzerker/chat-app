package com.chatapp.github;

import com.chatapp.github.Api.Build;
import com.chatapp.github.Api.FileEntry;
import com.chatapp.github.Api.FileList;
import com.chatapp.github.Api.GitHubPerson;
import com.chatapp.github.Api.FileView;
import com.chatapp.github.Api.Issue;
import com.chatapp.github.Api.Label;
import com.chatapp.github.Api.Meta;
import com.chatapp.github.Api.Overview;
import com.chatapp.github.Api.Page;
import com.chatapp.github.Api.Day;
import com.chatapp.github.Api.Language;
import com.chatapp.github.Api.Preview;
import com.chatapp.github.Api.Profile;
import com.chatapp.github.Api.Pull;
import com.chatapp.github.Api.Readme;
import com.chatapp.github.Api.Release;
import com.chatapp.github.Api.Result;
import com.chatapp.github.Api.UserRepo;
import com.chatapp.github.GitHubClient.Reply;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.function.BiFunction;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import tools.jackson.core.JacksonException;
import tools.jackson.core.JsonParser;
import tools.jackson.core.JsonToken;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * The repo viewer: public repos only. Every answer is checked against what GitHub says about the repo (private,
 * missing, blocked and renamed-away all become the same "repo_not_found"), kept in the cache, asked again with a
 * conditional request once it is not fresh, shared between identical requests in flight, and replaced by the saved
 * copy (flagged stale, with its age) when GitHub is busy or down.
 */
@Service
public class RepoService {

    // Trailing tokens are allowed because the file list reads one array element at a time from a stream.
    private static final JsonMapper JSON = JsonMapper.builder().disable(tools.jackson.databind.DeserializationFeature.FAIL_ON_TRAILING_TOKENS).build();
    private static final long STALE_MAX_SECONDS = 6 * 3600;
    private static final int JSON_MAX = 4_000_000;
    private static final int FILE_TEXT_MAX = 256 * 1024;
    private static final int README_MAX = 128 * 1024;
    private static final int TREE_MAX_ENTRIES = 5000;
    private static final int PER_PAGE = 30;
    private static final Set<String> STATES = Set.of("open", "closed", "all");
    private static final List<String> README_NAMES = List.of("README.md", "README.markdown", "README", "readme.md", "Readme.md", "README.rst", "README.txt");
    private static final String OVERVIEW_QUERY = "query($o:String!,$n:String!){repository(owner:$o,name:$n){"
            + "nameWithOwner description url isPrivate isArchived stargazerCount forkCount pushedAt "
            + "defaultBranchRef{name} primaryLanguage{name} licenseInfo{spdxId} "
            + "repositoryTopics(first:10){nodes{topic{name}}} "
            + "refs(refPrefix:\"refs/heads/\",first:30,orderBy:{field:ALPHABETICAL,direction:ASC}){totalCount nodes{name}} "
            + "releases(first:5,orderBy:{field:CREATED_AT,direction:DESC}){nodes{tagName name publishedAt isPrerelease isDraft}} "
            + readmeAliases() + "}}";

    private static final String PROFILE_QUERY = "query($l:String!){user(login:$l){login createdAt "
            + "followers{totalCount} "
            + "repositories(privacy:PUBLIC,ownerAffiliations:OWNER,first:100,orderBy:{field:PUSHED_AT,direction:DESC}){totalCount nodes{isFork "
            + "languages(first:5,orderBy:{field:SIZE,direction:DESC}){edges{size node{name}}}}} "
            + "contributionsCollection{contributionCalendar{totalContributions weeks{contributionDays{date contributionCount}}}}}}";

    private record Loaded(Object data, String etag) {}

    /** Asks GitHub. Returns null when GitHub says "not modified". Throws GitHubFailure. */
    private interface Loader {
        Loaded load(String etag);
    }

    private interface Shape {
        Object of(Reply r) throws Exception;
    }

    private record Hit(Object data, Instant at, boolean stale) {}

    private record Target(String owner, String repo, String key, Result<Meta> meta) {}

    private final GitHubClient gh;
    private final GitHubCache cache;
    private final GitHubProperties props;
    private final ConcurrentHashMap<String, CompletableFuture<Hit>> inFlight = new ConcurrentHashMap<>();
    /** user -> {minute, calls this minute} */
    private final ConcurrentHashMap<String, long[]> budget = new ConcurrentHashMap<>();

    RepoService(GitHubClient gh, GitHubCache cache, GitHubProperties props) {
        this.gh = gh;
        this.cache = cache;
        this.props = props;
    }

    // ---- calls ----

    public Result<Preview> preview(String url, String user) {
        String[] p = Names.githubLink(url);
        if (p == null || p.length < 2) {
            throw GitHubFailure.invalid();
        }
        String repo = p[1].endsWith(".git") ? p[1].substring(0, p[1].length() - 4) : p[1];
        String kind = "repo";
        Integer number = null;
        if (p.length >= 4 && (p[2].equals("pull") || p[2].equals("issues")) && p[3].matches("\\d{1,9}")) {
            kind = p[2].equals("pull") ? "pull" : "issue";
            number = Integer.valueOf(p[3]);
        } else if (p.length >= 3 && (p[2].equals("tree") || p[2].equals("blob"))) {
            kind = p[2];
        }
        Result<Meta> m = meta(Names.owner(p[0]), Names.repo(repo), user);
        return new Result<>(new Preview(kind, number, m.data()), m.fetchedAt(), m.ageSeconds(), m.stale());
    }

    /** For repo rooms: the repo's owner and name exactly as GitHub spells them. Throws repo_not_found unless the repo is public. */
    public String[] publicRepo(String url, String user) {
        return preview(url, user).data().repo().fullName().split("/", 2);
    }

    /** A GitHub user's own public repos, most recently pushed first: the first 100 (page.hasMore says there are more). */
    public Result<Page<UserRepo>> userRepos(String login, String user) {
        Names.owner(login);
        String key = login.toLowerCase();
        Loader l = rest("/users/" + Names.enc(login) + "/repos?type=owner&sort=pushed&per_page=100", JSON_MAX, false, r -> {
            List<UserRepo> items = new ArrayList<>();
            parse(r).forEach(j -> {
                // Fail closed, as for every repo: only an answer that says "private": false is listed.
                if (j.path("private").isBoolean() && !j.path("private").asBoolean(true) && j.path("full_name").isString()) {
                    String full = j.path("full_name").asString();
                    items.add(new UserRepo(full, text(j, "name"), text(j, "description"), "https://github.com/" + full, j.path("stargazers_count").asInt(0),
                            j.path("archived").asBoolean(false), j.path("fork").asBoolean(false), text(j, "pushed_at")));
                }
            });
            return new Page<>(items, 1, r.hasNext());
        });
        return result(fetch(key, key + "|userrepos", false, user, l), null);
    }

    /** GitHub accounts whose login matches q (a login-shaped prefix), at most 8. Cached like everything else; charged to the caller. */
    public List<GitHubPerson> searchUsers(String q, String user) {
        Names.owner(q);
        String key = "usersearch|" + q.toLowerCase();
        Loader l = rest("/search/users?per_page=8&q=" + Names.enc(q) + "+in:login", JSON_MAX, false, r -> {
            List<GitHubPerson> items = new ArrayList<>();
            parse(r).path("items").forEach(j -> {
                if ("User".equals(text(j, "type"))) {
                    items.add(new GitHubPerson(text(j, "login"), text(j, "avatar_url"), text(j, "html_url"), null));
                }
            });
            return items;
        });
        @SuppressWarnings("unchecked")
        List<GitHubPerson> found = (List<GitHubPerson>) fetch(key, key, false, user, l).data();
        return found;
    }

    /**
     * A person's public GitHub numbers (past year of contributions, followers, public repos, top languages, account age).
     * Needs the server token: contributions exist only in GraphQL. Without one it answers github_unavailable.
     * Private repos are never asked for (privacy:PUBLIC); forks do not count towards languages.
     */
    public Result<Profile> profile(String login, String user) {
        Names.owner(login);
        if (!gh.hasToken()) {
            throw GitHubFailure.tryLater(3600);
        }
        String key = login.toLowerCase();
        Loader l = etag -> loaded(gh.graphql(PROFILE_QUERY, Map.of("l", login)), r -> {
            JsonNode root = parse(r);
            JsonNode u = root.path("data").path("user");
            if (!u.isObject()) {
                boolean other = false; // a missing user is a NOT_FOUND error; anything else is GitHub having trouble
                for (JsonNode e : root.path("errors")) {
                    other |= !"NOT_FOUND".equals(e.path("type").asString(""));
                }
                throw other ? GitHubFailure.tryLater(60) : GitHubFailure.notFound();
            }
            List<Day> days = new ArrayList<>();
            JsonNode cal = u.path("contributionsCollection").path("contributionCalendar");
            cal.path("weeks").forEach(w -> w.path("contributionDays").forEach(d -> days.add(new Day(text(d, "date"), d.path("contributionCount").asInt(0)))));
            Map<String, Long> bytes = new HashMap<>();
            u.path("repositories").path("nodes").forEach(n -> {
                if (!n.path("isFork").asBoolean(true)) {
                    n.path("languages").path("edges").forEach(e -> bytes.merge(e.path("node").path("name").asString(""), e.path("size").asLong(0), Long::sum));
                }
            });
            long total = bytes.values().stream().mapToLong(Long::longValue).sum();
            List<Language> langs = bytes.entrySet().stream().filter(e -> !e.getKey().isEmpty() && e.getValue() > 0)
                    .sorted(Map.Entry.<String, Long>comparingByValue().reversed()).limit(5)
                    .map(e -> new Language(e.getKey(), (int) Math.round(100.0 * e.getValue() / total))).toList();
            return new Profile(text(u, "login"), "https://github.com/" + Names.enc(text(u, "login")), text(u, "createdAt"), u.path("followers").path("totalCount").asInt(0),
                    u.path("repositories").path("totalCount").asInt(0), cal.path("totalContributions").asInt(0), days, langs);
        });
        return result(fetch(key, key + "|profile", false, user, l, props.profileFreshSeconds()), null);
    }

    public Result<Overview> overview(String owner, String repo, String user) {
        Names.owner(owner);
        Names.repo(repo);
        if (gh.hasToken()) { // one GraphQL request, which also says whether the repo is private
            String key = lower(owner, repo);
            return result(fetch(key, key + "|overview", true, user, etag -> overviewFromGraphQl(owner, repo)), null);
        }
        Target t = target(owner, repo, user); // no token: the same answer from four small REST requests
        return result(fetch(t.key, t.key + "|overview", false, user, etag -> overviewFromRest(t)), t.meta);
    }

    public Result<FileList> files(String owner, String repo, String branch, String user) {
        String wanted = branch == null ? null : Names.branch(branch);
        Target t = target(owner, repo, user);
        String b = wanted == null ? t.meta.data().defaultBranch() : wanted;
        String path = base(t) + "/git/trees/" + Names.enc(b) + "?recursive=1";
        return result(fetch(t.key, t.key + "|tree|" + b, false, user, rest(path, JSON_MAX, true, r -> shapeTree(r, b))), t.meta);
    }

    public Result<FileView> file(String owner, String repo, String branch, String filePath, String user) {
        Names.path(filePath);
        String wanted = branch == null ? null : Names.branch(branch);
        Target t = target(owner, repo, user);
        String b = wanted == null ? t.meta.data().defaultBranch() : wanted;
        String path = base(t) + "/contents/" + Names.encPath(filePath) + "?ref=" + Names.enc(b);
        String key = t.key + "|file|" + b + "|" + filePath;
        return result(fetch(t.key, key, false, user, rest(path, JSON_MAX, false, r -> shapeFile(parse(r), t.meta.data().fullName(), filePath, b))), t.meta);
    }

    public Result<Page<Pull>> pulls(String owner, String repo, String state, Integer page, String user) {
        return list(owner, repo, "pulls", state, page, user, "/pulls?sort=updated&direction=desc&", RepoService::shapePulls);
    }

    public Result<Page<Issue>> issues(String owner, String repo, String state, Integer page, String user) {
        // The issues list also contains pull requests; they are dropped, so a page can have fewer than 30.
        return list(owner, repo, "issues", state, page, user, "/issues?sort=updated&direction=desc&", (j, full) -> shapeIssues(j));
    }

    public Result<Page<Build>> builds(String owner, String repo, Integer page, String user) {
        return list(owner, repo, "builds", "all", page, user, "/actions/runs?", (j, full) -> shapeBuilds(j.path("workflow_runs"), full));
    }

    // ---- shared flow ----

    private <T> Result<Page<T>> list(String owner, String repo, String what, String state, Integer page, String user, String query,
            BiFunction<JsonNode, String, List<T>> shape) {
        String s = state == null ? "open" : state;
        int pg = page == null ? 1 : page;
        if (!STATES.contains(s) || pg < 1 || pg > 50) {
            throw GitHubFailure.invalid();
        }
        Target t = target(owner, repo, user);
        String path = base(t) + query + (what.equals("builds") ? "" : "state=" + s + "&") + "per_page=" + PER_PAGE + "&page=" + pg;
        Loader l = rest(path, JSON_MAX, false, r -> new Page<>(shape.apply(JSON.readTree(r.body()), t.meta.data().fullName()), pg, r.hasNext()));
        return result(fetch(t.key, t.key + "|" + what + "|" + s + "|" + pg, false, user, l), t.meta);
    }

    /** Checks the repo against GitHub's own answer (cached briefly), and gives the name GitHub uses for it now. */
    private Target target(String owner, String repo, String user) {
        Names.owner(owner);
        Names.repo(repo);
        Result<Meta> m = meta(owner, repo, user);
        String[] p = m.data().fullName().split("/", 2);
        return new Target(Names.owner(p[0]), Names.repo(p[1]), m.data().fullName().toLowerCase(), m);
    }

    private Result<Meta> meta(String owner, String repo, String user) {
        String key = lower(owner, repo);
        Loader l = rest("/repos/" + Names.enc(owner) + "/" + Names.enc(repo), JSON_MAX, false, r -> shapeMeta(parse(r)));
        return result(fetch(key, key + "|meta", true, user, l), null);
    }

    /**
     * Cache, then one shared call to GitHub. gate is true for the answers that decide whether a repo may be shown:
     * "not there" then also wipes everything saved about the repo.
     */
    private Hit fetch(String repoKey, String key, boolean gate, String user, Loader loader) {
        return fetch(repoKey, key, gate, user, loader, props.freshSeconds());
    }

    private Hit fetch(String repoKey, String key, boolean gate, String user, Loader loader, int freshSeconds) {
        GitHubCache.Entry e = cache.get(key);
        if (e != null && age(e).toMillis() < freshSeconds * 1000L) {
            return saved(e, false);
        }
        CompletableFuture<Hit> mine = new CompletableFuture<>();
        CompletableFuture<Hit> other = inFlight.putIfAbsent(key, mine);
        if (other != null) { // the same question is already on its way to GitHub: share its answer
            try {
                return other.get(20, TimeUnit.SECONDS);
            } catch (ExecutionException ex) {
                throw ex.getCause() instanceof RuntimeException re ? re : GitHubFailure.tryLater(10);
            } catch (TimeoutException | InterruptedException ex) {
                if (ex instanceof InterruptedException) {
                    Thread.currentThread().interrupt();
                }
                throw GitHubFailure.tryLater(10);
            }
        }
        try {
            Hit h = ask(repoKey, key, gate, user, loader, e);
            mine.complete(h);
            return h;
        } catch (RuntimeException ex) {
            mine.completeExceptionally(ex);
            throw ex;
        } finally {
            inFlight.remove(key);
        }
    }

    private Hit ask(String repoKey, String key, boolean gate, String user, Loader loader, GitHubCache.Entry e) {
        charge(user);
        boolean haveCopy = e != null && e.missing() == null;
        try {
            Loaded l = loader.load(haveCopy ? e.etag() : null);
            GitHubCache.Entry n = l == null && haveCopy ? e.touched()
                    : l == null ? null : new GitHubCache.Entry(l.data(), l.etag(), Instant.now(), null, weight(l.data()));
            if (n == null) {
                throw GitHubFailure.tryLater(30);
            }
            cache.put(key, n);
            return new Hit(n.data(), n.fetchedAt(), false);
        } catch (GitHubFailure f) {
            if (f.status() == 422) { // too large: remembered, so GitHub is not asked again until the entry is stale
                cache.put(key, new GitHubCache.Entry(null, null, Instant.now(), f.code(), 0));
                throw f;
            }
            if (f.status() == 404) {
                GitHubFailure gone = gate ? GitHubFailure.repoNotFound() : f;
                if (gate) {
                    cache.purgeRepo(repoKey);
                    if (haveCopy && e.data() instanceof Meta old) {
                        cache.purgeRepo(old.fullName().toLowerCase());
                    }
                }
                cache.put(key, new GitHubCache.Entry(null, null, Instant.now(), gone.code(), 0));
                throw gone;
            }
            if (f.status() == 503 && haveCopy && age(e).toSeconds() <= STALE_MAX_SECONDS) {
                return saved(e, true);
            }
            throw f;
        }
    }

    private Hit saved(GitHubCache.Entry e, boolean stale) {
        if (e.missing() != null) {
            throw switch (e.missing()) {
                case "repo_not_found" -> GitHubFailure.repoNotFound();
                case "too_large" -> GitHubFailure.tooLarge();
                default -> GitHubFailure.notFound();
            };
        }
        return new Hit(e.data(), e.fetchedAt(), stale);
    }

    /** A user may cause only so many calls to GitHub per minute; the shared limit is not theirs alone. */
    private void charge(String user) {
        charge(user, 1);
    }

    /** For callers that make several GitHub calls for one user action (a repo room's refresh): slowDown (429) when the minute's budget is spent. */
    public void charge(String user, int calls) {
        long now = System.currentTimeMillis();
        long minute = now / 60_000;
        long[] w = budget.compute(user, (k, v) -> v == null || v[0] != minute ? new long[] {minute, calls} : new long[] {minute, v[1] + calls});
        if (w[1] > props.userFetchesPerMinute()) {
            throw GitHubFailure.slowDown(60 - now / 1000 % 60);
        }
        if (budget.size() > 10_000) {
            budget.values().removeIf(v -> v[0] != minute);
        }
    }

    @SuppressWarnings("unchecked")
    private <T> Result<T> result(Hit h, Result<?> gate) {
        Instant at = gate != null && gate.fetchedAt().isBefore(h.at()) ? gate.fetchedAt() : h.at();
        boolean stale = h.stale() || gate != null && gate.stale();
        return new Result<>((T) h.data(), at, Math.max(0, Duration.between(at, Instant.now()).toSeconds()), stale);
    }

    private static Duration age(GitHubCache.Entry e) {
        return Duration.between(e.fetchedAt(), Instant.now());
    }

    private static int weight(Object data) {
        return JSON.writeValueAsBytes(data).length + 200;
    }

    private static String lower(String owner, String repo) {
        return (owner + "/" + repo).toLowerCase();
    }

    private static String base(Target t) {
        return "/repos/" + Names.enc(t.owner) + "/" + Names.enc(t.repo);
    }

    // ---- asking GitHub ----

    /** One conditional GET. 304 means the saved copy is still right (null); any other non-200 answer means "not there". */
    private Loader rest(String path, int max, boolean allowCut, Shape shape) {
        return etag -> loaded(gh.get(path, GitHubClient.JSON_ACCEPT, etag, max, allowCut), shape);
    }

    private static Loaded loaded(Reply r, Shape shape) {
        if (r.status() == 304) {
            return null;
        }
        if (r.status() != 200) {
            throw GitHubFailure.notFound();
        }
        try {
            return new Loaded(shape.of(r), r.etag());
        } catch (GitHubFailure f) {
            throw f;
        } catch (Exception e) { // GitHub sent something we cannot read
            LoggerFactory.getLogger(RepoService.class).warn("Unreadable GitHub answer: {}", e.toString());
            throw GitHubFailure.tryLater(60);
        }
    }

    private static JsonNode parse(Reply r) {
        return JSON.readTree(r.body());
    }

    private Loaded overviewFromGraphQl(String owner, String repo) {
        return loaded(gh.graphql(OVERVIEW_QUERY, Map.of("o", owner, "n", repo)), r -> {
            JsonNode root = parse(r);
            JsonNode g = root.path("data").path("repository");
            if (g.isObject()) {
                if (!g.path("isPrivate").isBoolean() || g.path("isPrivate").asBoolean(true)) {
                    throw GitHubFailure.repoNotFound();
                }
                String full = g.path("nameWithOwner").asString();
                Meta meta = new Meta(full, text(g, "description"), "https://github.com/" + full, text(g.path("defaultBranchRef"), "name"),
                        g.path("stargazerCount").asInt(0), g.path("forkCount").asInt(0), text(g.path("primaryLanguage"), "name"),
                        text(g.path("licenseInfo"), "spdxId"), topics(g.path("repositoryTopics").path("nodes")), g.path("isArchived").asBoolean(false),
                        text(g, "pushedAt"));
                Readme readme = null;
                for (int i = 0; i < README_NAMES.size() && readme == null; i++) {
                    JsonNode b = g.path("r" + i);
                    if (b.path("text").isString() && !b.path("isBinary").asBoolean(false)) {
                        readme = readme(README_NAMES.get(i), b.path("text").asString(), b.path("isTruncated").asBoolean(false));
                    }
                }
                List<String> branches = new ArrayList<>();
                g.path("refs").path("nodes").forEach(n -> branches.add(n.path("name").asString()));
                List<Release> releases = new ArrayList<>();
                g.path("releases").path("nodes").forEach(n -> {
                    if (!n.path("isDraft").asBoolean(false)) {
                        releases.add(release(full, text(n, "tagName"), text(n, "name"), text(n, "publishedAt"), n.path("isPrerelease").asBoolean(false)));
                    }
                });
                return new Overview(meta, readme, branches, g.path("refs").path("totalCount").asInt(0) > branches.size(), releases);
            }
            boolean other = false; // a private or missing repo is a NOT_FOUND error; anything else is GitHub having trouble
            for (JsonNode e : root.path("errors")) {
                other |= !"NOT_FOUND".equals(e.path("type").asString(""));
            }
            throw other ? GitHubFailure.tryLater(60) : GitHubFailure.repoNotFound();
        });
    }

    private Loaded overviewFromRest(Target t) {
        String b = base(t);
        Reply rd = gh.get(b + "/readme", GitHubClient.JSON_ACCEPT, null, JSON_MAX, false);
        Reply rel = gh.get(b + "/releases?per_page=5", GitHubClient.JSON_ACCEPT, null, JSON_MAX, false);
        return loaded(gh.get(b + "/branches?per_page=30", GitHubClient.JSON_ACCEPT, null, JSON_MAX, false), br -> {
            String full = t.meta.data().fullName();
            Readme readme = null;
            if (rd.status() == 200) {
                JsonNode j = parse(rd);
                FileView f = shapeFile(j, full, j.path("path").asString("README"), t.meta.data().defaultBranch());
                readme = f.kind().equals("text") ? readme(j.path("name").asString("README"), f.content(), f.truncated()) : null;
            }
            List<String> branches = new ArrayList<>();
            parse(br).forEach(n -> branches.add(n.path("name").asString()));
            List<Release> releases = new ArrayList<>();
            if (rel.status() == 200) {
                parse(rel).forEach(n -> {
                    if (!n.path("draft").asBoolean(false)) {
                        releases.add(release(full, text(n, "tag_name"), text(n, "name"), text(n, "published_at"), n.path("prerelease").asBoolean(false)));
                    }
                });
            }
            return new Overview(t.meta.data(), readme, branches, br.hasNext(), releases);
        });
    }

    // ---- shaping what GitHub sent ----

    private static Meta shapeMeta(JsonNode j) {
        // Fail closed: only an answer that says "private": false and (if it says) "visibility": "public" is shown.
        boolean open = j.path("private").isBoolean() && !j.path("private").asBoolean(true)
                && "public".equals(j.path("visibility").asString("public")) && j.path("full_name").isString();
        if (!open) {
            throw GitHubFailure.repoNotFound();
        }
        String full = j.path("full_name").asString();
        List<String> topics = new ArrayList<>();
        j.path("topics").forEach(n -> topics.add(n.asString("")));
        return new Meta(full, text(j, "description"), "https://github.com/" + full, text(j, "default_branch"), j.path("stargazers_count").asInt(0),
                j.path("forks_count").asInt(0), text(j, "language"), text(j.path("license"), "spdx_id"), topics,
                j.path("archived").asBoolean(false), text(j, "pushed_at"));
    }

    private static List<String> topics(JsonNode nodes) {
        List<String> out = new ArrayList<>();
        nodes.forEach(n -> out.add(n.path("topic").path("name").asString("")));
        return out;
    }

    private static Readme readme(String name, String text, boolean truncated) {
        boolean cut = truncated || text.length() > README_MAX;
        if (text.length() > README_MAX) {
            text = text.substring(0, Character.isHighSurrogate(text.charAt(README_MAX - 1)) ? README_MAX - 1 : README_MAX);
        }
        String lower = name.toLowerCase();
        return new Readme(name, lower.endsWith(".md") || lower.endsWith(".markdown") ? "markdown" : "text", text, cut);
    }

    private static Release release(String full, String tag, String name, String at, boolean pre) {
        return new Release(tag, name, at, pre, tag == null ? null : "https://github.com/" + full + "/releases/tag/" + Names.enc(tag));
    }

    private static FileList shapeTree(Reply r, String branch) {
        List<FileEntry> out = new ArrayList<>();
        boolean cut = r.cut();
        try (JsonParser p = JSON.createParser(r.body())) {
            if (p.nextToken() != JsonToken.START_OBJECT) {
                throw GitHubFailure.tryLater(60);
            }
            while (p.nextToken() == JsonToken.PROPERTY_NAME) {
                String name = p.currentName();
                JsonToken v = p.nextToken();
                if (name.equals("tree") && v == JsonToken.START_ARRAY) {
                    while (p.nextToken() == JsonToken.START_OBJECT) {
                        if (out.size() >= TREE_MAX_ENTRIES) {
                            return new FileList(branch, out, true); // stop reading: the rest is not needed
                        }
                        JsonNode n = JSON.readTree(p);
                        String mode = n.path("mode").asString("");
                        boolean dir = n.path("type").asString("").equals("tree");
                        out.add(new FileEntry(n.path("path").asString(), dir ? "dir" : mode.equals("120000") ? "symlink" : mode.equals("160000") ? "submodule" : "file",
                                dir || !n.path("size").isNumber() ? null : n.path("size").asLong()));
                    }
                } else if (name.equals("truncated") && v.isBoolean()) {
                    cut |= p.getBooleanValue();
                } else {
                    p.skipChildren();
                }
            }
        } catch (JacksonException e) {
            if (!r.cut()) {
                throw e;
            }
            cut = true; // the answer itself was too long and ended in the middle: keep what was read
        }
        return new FileList(branch, out, cut);
    }

    /** One file from the contents API. Nothing is followed: symlinks and submodules are reported, not opened. */
    private static FileView shapeFile(JsonNode j, String full, String path, String branch) {
        String link = "https://github.com/" + full + "/blob/" + Names.enc(branch) + "/" + Names.encPath(path);
        if (j.isArray()) {
            return new FileView(path, branch, "directory", 0, null, false, null, null, link);
        }
        long size = j.path("size").asLong(0);
        switch (j.path("type").asString("")) {
            case "symlink":
                return new FileView(path, branch, "symlink", size, null, false, text(j, "target"), null, link);
            case "submodule":
                String url = text(j, "submodule_git_url");
                return new FileView(path, branch, "submodule", 0, null, false, null, url != null && url.startsWith("https://github.com/") ? url : null, link);
            case "file":
                break;
            default:
                throw GitHubFailure.notFound();
        }
        String b64 = j.path("content").asString("");
        if (!"base64".equals(j.path("encoding").asString("")) || b64.isEmpty() && size > 0) {
            return new FileView(path, branch, "too_large", size, null, true, null, null, link); // over 1 MB: GitHub sends no content
        }
        byte[] bytes = Base64.getMimeDecoder().decode(b64);
        boolean cut = bytes.length > FILE_TEXT_MAX;
        if (cut) {
            int end = FILE_TEXT_MAX;
            while (end > 0 && (bytes[end] & 0xC0) == 0x80) {
                end--; // do not cut a character in half
            }
            bytes = Arrays.copyOf(bytes, end);
        }
        for (int i = 0; i < Math.min(bytes.length, 8000); i++) {
            if (bytes[i] == 0) {
                return new FileView(path, branch, "binary", size, null, false, null, null, link);
            }
        }
        try {
            String content = StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString();
            return new FileView(path, branch, "text", size, content, cut, null, null, link);
        } catch (CharacterCodingException e) {
            return new FileView(path, branch, "binary", size, null, false, null, null, link);
        }
    }

    private static List<Pull> shapePulls(JsonNode j, String full) {
        List<Pull> out = new ArrayList<>();
        j.forEach(n -> out.add(new Pull(n.path("number").asInt(), n.path("title").asString(""), n.path("state").asString(""),
                n.path("draft").asBoolean(false), n.path("merged_at").isString(), text(n.path("user"), "login"), avatar(n.path("user")),
                text(n.path("head"), "ref"), text(n.path("base"), "ref"), labels(n.path("labels")), text(n, "created_at"), text(n, "updated_at"),
                "https://github.com/" + full + "/pull/" + n.path("number").asInt())));
        return out;
    }

    private static List<Issue> shapeIssues(JsonNode j) {
        List<Issue> out = new ArrayList<>();
        j.forEach(n -> {
            if (!n.has("pull_request")) {
                String url = n.path("html_url").asString("");
                out.add(new Issue(n.path("number").asInt(), n.path("title").asString(""), n.path("state").asString(""), text(n.path("user"), "login"),
                        avatar(n.path("user")), labels(n.path("labels")), n.path("comments").asInt(0), text(n, "created_at"), text(n, "updated_at"),
                        url.startsWith("https://github.com/") ? url : null));
            }
        });
        return out;
    }

    private static List<Build> shapeBuilds(JsonNode runs, String full) {
        List<Build> out = new ArrayList<>();
        runs.forEach(n -> out.add(new Build(n.path("id").asLong(), text(n, "name"), text(n, "display_title"), text(n, "status"), text(n, "conclusion"),
                text(n, "head_branch"), text(n, "event"), n.path("run_number").asInt(), text(n, "created_at"), text(n, "updated_at"),
                "https://github.com/" + full + "/actions/runs/" + n.path("id").asLong())));
        return out;
    }

    private static List<Label> labels(JsonNode j) {
        List<Label> out = new ArrayList<>();
        j.forEach(n -> out.add(new Label(n.path("name").asString(""), n.path("color").asString("").matches("[0-9a-fA-F]{6}") ? n.path("color").asString() : null)));
        return out;
    }

    private static String avatar(JsonNode user) {
        String u = user.path("avatar_url").asString("");
        return u.startsWith("https://avatars.githubusercontent.com/") ? u : null;
    }

    /** A string field, or null when it is missing or not a string. */
    private static String text(JsonNode n, String field) {
        JsonNode v = n.path(field);
        return v.isString() ? v.asString() : null;
    }

    private static String readmeAliases() {
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < README_NAMES.size(); i++) {
            b.append("r").append(i).append(":object(expression:\"HEAD:").append(README_NAMES.get(i)).append("\"){...on Blob{text isTruncated isBinary}} ");
        }
        return b.toString();
    }
}
