package com.chatapp.chat;

import com.chatapp.chat.RepoActivityService.Listing;
import com.chatapp.chat.RepoActivityService.Refreshed;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** The Activity tab of a repo room. Members only; the checks themselves are in RepoActivityService. */
@RestController
@RequestMapping("/api/v1/conversations/{id}")
class RepoActivityController {

    private final RepoActivityService activity;

    RepoActivityController(RepoActivityService activity) {
        this.activity = activity;
    }

    /** Newest first. kind (pr, branch, issue, build, release) filters; before is the next_before of the previous page; limit is 1-50 (default 30). */
    @GetMapping("/activity")
    Listing list(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @RequestParam(required = false) String kind,
            @RequestParam(required = false) String before, @RequestParam(required = false) Integer limit) {
        return activity.list(me(jwt), id, kind, before, limit);
    }

    /** Checks GitHub now (at most once a minute per room). 200 also when it was too soon: see refreshed. */
    @PostMapping("/refresh")
    Refreshed refresh(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        return activity.refresh(me(jwt), id);
    }

    private static UUID me(Jwt jwt) {
        return UUID.fromString(jwt.getSubject());
    }
}
