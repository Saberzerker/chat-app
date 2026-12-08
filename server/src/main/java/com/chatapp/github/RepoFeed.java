package com.chatapp.github;

import com.chatapp.github.GitHubClient.Reply;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * What happened in a repo, for repo rooms' Activity tab. Five lists plus the repo itself, each a conditional request:
 * a list that did not change comes back as a free 304 and gives no events. Public repos only: the same "private" check
 * as the viewer, on every call. Titles, names and actors are untrusted: cut to length and stripped of control
 * characters here, and never treated as anything but text.
 */
@Service
public class RepoFeed {

    /** Calls one full check makes (the repo plus five lists). A refresh is charged this much of the user's budget. */
    public static final int CALLS = 6;
    public static final int MAX_TITLE = 300;
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final int MAX_BYTES = 2_000_000;
    private static final String LISTS = "per_page=30";

    /** action is opened, merged, closed, created, published, or a build's conclusion. actor and at may be null/unknown (at then is now). */
    public record Event(String id, String kind, String action, String title, String url, String actor, Instant at) {}

    /** gone: private, missing or blocked (stop checking). etags: all of them, to save with the events. */
    public record Poll(List<Event> events, Map<String, String> etags, boolean gone) {}

    private final GitHubClient gh;

    RepoFeed(GitHubClient gh) {
        this.gh = gh;
    }

    /** Throws GitHubFailure (503 with a wait) when GitHub is busy or has told us to wait; nothing is returned half-done then. */
    public Poll poll(String owner, String repo, Map<String, String> known) {
        Names.owner(owner);
        Names.repo(repo);
        String base = "/repos/" + Names.enc(owner) + "/" + Names.enc(repo);
        String full = owner + "/" + repo;
        Map<String, String> etags = new HashMap<>(known);
        List<Event> out = new ArrayList<>();

        Reply meta = gh.get(base, GitHubClient.JSON_ACCEPT, known.get("meta"), MAX_BYTES, false);
        if (meta.status() != 304) {
            if (meta.status() != 200 || !open(meta)) {
                return new Poll(List.of(), known, true);
            }
            etags.put("meta", meta.etag());
        }
        list("pulls", base + "/pulls?state=all&sort=updated&direction=desc&" + LISTS, known, etags, j -> pulls(j, full, out));
        list("issues", base + "/issues?state=all&sort=updated&direction=desc&" + LISTS, known, etags, j -> issues(j, full, out));
        list("branches", base + "/branches?per_page=100", known, etags, j -> branches(j, full, out));
        list("runs", base + "/actions/runs?status=completed&" + LISTS, known, etags, j -> builds(j.path("workflow_runs"), full, out));
        list("releases", base + "/releases?per_page=10", known, etags, j -> releases(j, full, out));
        return new Poll(out, etags, false);
    }

    private interface Shape {
        void into(JsonNode j);
    }

    /** One conditional list. 304, a list GitHub refuses (issues turned off), or one too large or unreadable: no events from it this time. */
    private void list(String name, String path, Map<String, String> known, Map<String, String> etags, Shape shape) {
        Reply r;
        try {
            r = gh.get(path, GitHubClient.JSON_ACCEPT, known.get(name), MAX_BYTES, false);
        } catch (GitHubFailure f) {
            if (f.status() == 422) {
                return;
            }
            throw f;
        }
        if (r.status() != 200) {
            return;
        }
        try {
            shape.into(JSON.readTree(r.body()));
            etags.put(name, r.etag());
        } catch (RuntimeException e) { // GitHub sent something unexpected: skip it, and ask again without the old ETag
            etags.remove(name);
        }
    }

    // ---- shaping ----

    /** Fail closed, as in the viewer: only an answer that says "private": false (and "public" if it says) is a public repo. */
    private static boolean open(Reply r) {
        try {
            JsonNode j = JSON.readTree(r.body());
            return j.path("private").isBoolean() && !j.path("private").asBoolean(true) && "public".equals(j.path("visibility").asString("public"));
        } catch (RuntimeException e) {
            return false;
        }
    }

    private static void pulls(JsonNode j, String full, List<Event> out) {
        for (JsonNode n : j) {
            int no = n.path("number").asInt();
            String title = clean(text(n, "title"), MAX_TITLE), actor = clean(text(n.path("user"), "login"), 100);
            String url = "https://github.com/" + full + "/pull/" + no;
            add(out, "pr:" + no + ":opened", "pr", "opened", title, url, actor, time(n, "created_at"));
            if (n.path("merged_at").isString()) {
                add(out, "pr:" + no + ":merged", "pr", "merged", title, url, actor, time(n, "merged_at"));
            } else if (n.path("closed_at").isString()) {
                add(out, "pr:" + no + ":closed", "pr", "closed", title, url, actor, time(n, "closed_at"));
            }
        }
    }

    private static void issues(JsonNode j, String full, List<Event> out) {
        for (JsonNode n : j) {
            if (n.has("pull_request")) { // the issues list also holds pull requests
                continue;
            }
            int no = n.path("number").asInt();
            String title = clean(text(n, "title"), MAX_TITLE), actor = clean(text(n.path("user"), "login"), 100);
            String url = "https://github.com/" + full + "/issues/" + no;
            add(out, "issue:" + no + ":opened", "issue", "opened", title, url, actor, time(n, "created_at"));
            if (n.path("closed_at").isString()) {
                add(out, "issue:" + no + ":closed", "issue", "closed", title, url, actor, time(n, "closed_at"));
            }
        }
    }

    /**
     * shortcut: only the first 100 branches (A to Z) are seen, and GitHub gives no creation time, so a branch's time is
     * when it was first noticed. Upgrade to the events API or a GraphQL refs query if repos with over 100 branches matter.
     */
    private static void branches(JsonNode j, String full, List<Event> out) {
        for (JsonNode n : j) {
            String name = clean(text(n, "name"), 250);
            if (name != null) {
                add(out, "branch:" + name, "branch", "created", name, "https://github.com/" + full + "/tree/" + Names.encPath(name), null, null);
            }
        }
    }

    private static void builds(JsonNode runs, String full, List<Event> out) {
        for (JsonNode n : runs) {
            long id = n.path("id").asLong();
            String conclusion = clean(text(n, "conclusion"), 40);
            if (id <= 0 || conclusion == null) {
                continue;
            }
            String name = clean(text(n, "name"), 100), what = clean(text(n, "display_title"), MAX_TITLE);
            add(out, "build:" + id + ":" + n.path("run_attempt").asInt(1), "build", conclusion, name == null ? what : what == null ? name : clean(name + ": " + what, MAX_TITLE),
                    "https://github.com/" + full + "/actions/runs/" + id, clean(text(n.path("actor"), "login"), 100), time(n, "updated_at"));
        }
    }

    private static void releases(JsonNode j, String full, List<Event> out) {
        for (JsonNode n : j) {
            String tag = text(n, "tag_name");
            if (n.path("draft").asBoolean(false) || tag == null || !n.path("id").isNumber()) {
                continue;
            }
            String name = clean(text(n, "name"), MAX_TITLE);
            add(out, "release:" + n.path("id").asLong(), "release", "published", name == null ? clean(tag, MAX_TITLE) : name,
                    "https://github.com/" + full + "/releases/tag/" + Names.enc(tag), clean(text(n.path("author"), "login"), 100), time(n, "published_at"));
        }
    }

    private static void add(List<Event> out, String id, String kind, String action, String title, String url, String actor, Instant at) {
        out.add(new Event(id, kind, action, title, url, actor, at));
    }

    private static Instant time(JsonNode n, String field) {
        try {
            return n.path(field).isString() ? Instant.parse(n.path(field).asString()) : null;
        } catch (RuntimeException e) {
            return null;
        }
    }

    private static String text(JsonNode n, String field) {
        JsonNode v = n.path(field);
        return v.isString() ? v.asString() : null;
    }

    /** Text from GitHub, as data: control characters (Postgres refuses NUL) become spaces, then cut to max characters. Blank becomes null. */
    static String clean(String s, int max) {
        if (s == null) {
            return null;
        }
        s = s.replaceAll("[\\p{Cntrl}\\p{Cs}\\u2028\\u2029]", " ").strip();
        if (s.length() > max) {
            s = s.substring(0, Character.isHighSurrogate(s.charAt(max - 1)) ? max - 1 : max);
        }
        return s.isEmpty() ? null : s;
    }
}
