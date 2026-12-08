package com.chatapp.github;

import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/** Wherever a call reaches GitHub (the viewer, my repos, creating a repo room) a failure answers the same way. */
@RestControllerAdvice
class FailureAdvice {

    /** {"code": ...} with the status; 429 and 503 also say how long to wait. Never GitHub's own message. */
    @ExceptionHandler(GitHubFailure.class)
    ResponseEntity<Map<String, Object>> failed(GitHubFailure f) {
        return respond(f);
    }

    static ResponseEntity<Map<String, Object>> respond(GitHubFailure f) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("code", f.code());
        var res = ResponseEntity.status(f.status());
        if (f.retryAfter() > 0) {
            body.put("retry_after_seconds", f.retryAfter());
            res = res.header(HttpHeaders.RETRY_AFTER, String.valueOf(f.retryAfter()));
        }
        return res.body(body);
    }
}
