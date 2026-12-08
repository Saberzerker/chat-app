package com.chatapp.github;

import com.chatapp.github.Api.Build;
import com.chatapp.github.Api.FileList;
import com.chatapp.github.Api.FileView;
import com.chatapp.github.Api.Issue;
import com.chatapp.github.Api.Overview;
import com.chatapp.github.Api.Page;
import com.chatapp.github.Api.Preview;
import com.chatapp.github.Api.Pull;
import com.chatapp.github.Api.Result;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.http.HttpHeaders;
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

    RepoController(RepoService service) {
        this.service = service;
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

    /** {"code": ...} with the status; 429 and 503 also say how long to wait. Never GitHub's own message. */
    @ExceptionHandler(GitHubFailure.class)
    ResponseEntity<Map<String, Object>> failed(GitHubFailure f) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("code", f.code());
        var res = ResponseEntity.status(f.status());
        if (f.retryAfter() > 0) {
            body.put("retry_after_seconds", f.retryAfter());
            res = res.header(HttpHeaders.RETRY_AFTER, String.valueOf(f.retryAfter()));
        }
        return res.body(body);
    }

    /** A page number that is not a number. */
    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    ResponseEntity<Map<String, Object>> badParameter() {
        return failed(GitHubFailure.invalid());
    }
}
