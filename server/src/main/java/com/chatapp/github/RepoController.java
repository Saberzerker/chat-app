package com.chatapp.github;

import com.chatapp.github.Api.Build;
import com.chatapp.github.Api.FileList;
import com.chatapp.github.Api.GitHubPerson;
import com.chatapp.github.Api.FileView;
import com.chatapp.github.Api.Issue;
import com.chatapp.github.Api.Overview;
import com.chatapp.github.Api.Page;
import com.chatapp.github.Api.Preview;
import com.chatapp.github.Api.Profile;
import com.chatapp.github.Api.Pull;
import com.chatapp.github.Api.Result;
import com.chatapp.github.Api.UserRepo;
import com.chatapp.profile.ProfileService;
import com.chatapp.profile.PublicProfile;
import java.util.HashMap;
import com.chatapp.sandbox.Wall;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

/** The repo viewer for any public GitHub repo. Needs a login (any user), but never touches the user's own GitHub. */
@RestController
@RequestMapping("/api/v1")
class RepoController {

    private final RepoService service;
    private final JdbcClient db;
    private final ProfileService profiles;
    private final Wall wall;

    RepoController(RepoService service, JdbcClient db, ProfileService profiles, Wall wall) {
        this.wall = wall;
        this.service = service;
        this.db = db;
        this.profiles = profiles;
    }

    /**
     * The caller's own public repos. The GitHub login comes from the profile (set from the GitHub identity Supabase
     * stores, never editable), so nobody can list someone else's. A Google user has none: an empty list, GitHub not asked.
     */
    @GetMapping("/me/repos")
    Result<Page<UserRepo>> mine(@AuthenticationPrincipal Jwt jwt) {
        UUID me = UUID.fromString(jwt.getSubject());
        profiles.ensureExists(me);
        String login = db.sql("select github_username from public.profiles where id = :id").param("id", me).query(String.class).optional().orElse(null);
        if (login == null) {
            return new Result<>(new Page<>(List.of(), 1, false), Instant.now(), 0, false);
        }
        return service.userRepos(login, jwt.getSubject());
    }

    /**
     * Someone's public GitHub numbers for their profile card. The login is the one stored on their profile, never typed by
     * the caller. 404 when they have no GitHub login (or no profile).
     */
    @GetMapping("/users/{id}/github")
    Result<Profile> profile(@AuthenticationPrincipal Jwt jwt, @PathVariable String id) {
        UUID who;
        try {
            who = UUID.fromString(id);
        } catch (IllegalArgumentException e) {
            throw GitHubFailure.notFound();
        }
        profiles.ensureExists(UUID.fromString(jwt.getSubject()));
        if (!wall.allows(UUID.fromString(jwt.getSubject()), who)) {
            throw GitHubFailure.notFound(); // same answer as for nobody
        }
        String login = db.sql("select github_username from public.profiles where id = :id").param("id", who).query(String.class).optional().orElse(null);
        if (login == null || login.isBlank()) {
            throw GitHubFailure.notFound();
        }
        return service.profile(login, jwt.getSubject());
    }

    /**
     * Find people on GitHub to message or invite. Only for someone signed in with GitHub (so never a demo account, which
     * stays behind the sandbox wall). A result whose login belongs to someone here carries their public profile.
     */
    @GetMapping("/github/users")
    List<GitHubPerson> githubUsers(@RequestParam String q, @AuthenticationPrincipal Jwt jwt) {
        UUID me = UUID.fromString(jwt.getSubject());
        profiles.ensureExists(me);
        boolean github = db.sql("select github_username is not null and sandbox_id is null from public.profiles where id = :id").param("id", me)
                .query(Boolean.class).optional().orElse(false);
        if (!github) {
            return List.of();
        }
        List<GitHubPerson> found = service.searchUsers(q.trim(), jwt.getSubject());
        if (found.isEmpty()) {
            return found;
        }
        Map<String, PublicProfile> here = new HashMap<>();
        db.sql("select id, username, display_name, avatar_path, github_username from public.profiles where sandbox_id is null and id <> :me and lower(github_username) in (:logins)")
                .param("me", me).param("logins", found.stream().map(p -> p.login().toLowerCase()).toList())
                .query((rs, i) -> new PublicProfile(rs.getObject("id", UUID.class), rs.getString("username"), rs.getString("display_name"), rs.getString("avatar_path"), rs.getString("github_username"), false))
                .list().forEach(p -> here.put(p.githubUsername().toLowerCase(), p));
        return found.stream().map(p -> p.withOnApp(here.get(p.login().toLowerCase()))).toList();
    }

    @GetMapping("/github/preview")
    Result<Preview> preview(@AuthenticationPrincipal Jwt jwt, @RequestParam String url) {
        return service.preview(url, jwt.getSubject());
    }

    @GetMapping("/repos/{owner}/{repo}")
    Result<Overview> overview(@AuthenticationPrincipal Jwt jwt, @PathVariable String owner, @PathVariable String repo) {
        return service.overview(owner, repo, jwt.getSubject());
    }

    @GetMapping("/repos/{owner}/{repo}/files")
    Result<FileList> files(@AuthenticationPrincipal Jwt jwt, @PathVariable String owner, @PathVariable String repo,
            @RequestParam(required = false) String branch) {
        return service.files(owner, repo, branch, jwt.getSubject());
    }

    @GetMapping("/repos/{owner}/{repo}/file")
    Result<FileView> file(@AuthenticationPrincipal Jwt jwt, @PathVariable String owner, @PathVariable String repo,
            @RequestParam(required = false) String branch, @RequestParam String path) {
        return service.file(owner, repo, branch, path, jwt.getSubject());
    }

    @GetMapping("/repos/{owner}/{repo}/pulls")
    Result<Page<Pull>> pulls(@AuthenticationPrincipal Jwt jwt, @PathVariable String owner, @PathVariable String repo,
            @RequestParam(required = false) String state, @RequestParam(required = false) Integer page) {
        return service.pulls(owner, repo, state, page, jwt.getSubject());
    }

    @GetMapping("/repos/{owner}/{repo}/issues")
    Result<Page<Issue>> issues(@AuthenticationPrincipal Jwt jwt, @PathVariable String owner, @PathVariable String repo,
            @RequestParam(required = false) String state, @RequestParam(required = false) Integer page) {
        return service.issues(owner, repo, state, page, jwt.getSubject());
    }

    @GetMapping("/repos/{owner}/{repo}/builds")
    Result<Page<Build>> builds(@AuthenticationPrincipal Jwt jwt, @PathVariable String owner, @PathVariable String repo,
            @RequestParam(required = false) Integer page) {
        return service.builds(owner, repo, page, jwt.getSubject());
    }

    /** A page number that is not a number. */
    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    ResponseEntity<Map<String, Object>> badParameter() {
        return FailureAdvice.respond(GitHubFailure.invalid());
    }
}
