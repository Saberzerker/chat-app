package com.chatapp.chat;

import com.chatapp.chat.Api.Asked;
import com.chatapp.chat.Api.JoinRequest;
import com.chatapp.chat.Api.JoinRequests;
import com.chatapp.chat.Api.Preview;
import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Repo rooms: the preview anyone may open, and the join requests. Access is checked inside the service, from the login token. */
@RestController
@RequestMapping("/api/v1")
class RepoRoomController {

    record DecisionRequest(String status) {
        @AssertTrue
        boolean isUsable() {
            return "approved".equals(status) || "declined".equals(status);
        }
    }

    private final RepoRoomService rooms;

    RepoRoomController(RepoRoomService rooms) {
        this.rooms = rooms;
    }

    @GetMapping("/conversations/{id}/preview")
    Preview preview(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        return rooms.preview(me(jwt), id);
    }

    /** Ask to join. 201 for a new request, 200 for the one already open. */
    @PostMapping("/conversations/{id}/join-requests")
    ResponseEntity<JoinRequest> ask(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        Asked a = rooms.ask(me(jwt), id);
        return ResponseEntity.status(a.created() ? HttpStatus.CREATED : HttpStatus.OK).body(a.request());
    }

    /** Active admins only: the requests waiting. */
    @GetMapping("/conversations/{id}/join-requests")
    JoinRequests list(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        return rooms.list(me(jwt), id);
    }

    /** Active admins only: {"status": "approved" | "declined"}. */
    @PatchMapping("/conversations/{id}/join-requests/{requestId}")
    JoinRequest decide(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @PathVariable UUID requestId, @Valid @RequestBody DecisionRequest body) {
        return rooms.decide(me(jwt), id, requestId, body.status());
    }

    /** The requester takes their own waiting request back. 204 also when there is nothing to take back. */
    @DeleteMapping("/conversations/{id}/join-requests/{requestId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void withdraw(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @PathVariable UUID requestId) {
        rooms.withdraw(me(jwt), id, requestId);
    }

    record DeleteRoomRequest(String repoFullName) {}

    /** Active admins only: deletes the room for everyone. The body must name the repo ("owner/name", exactly) as a typed confirmation. */
    @DeleteMapping("/rooms/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void deleteRoom(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @RequestBody DeleteRoomRequest body) {
        rooms.delete(me(jwt), id, body.repoFullName());
    }

    private static UUID me(Jwt jwt) {
        return UUID.fromString(jwt.getSubject());
    }
}
