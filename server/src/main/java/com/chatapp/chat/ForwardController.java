package com.chatapp.chat;

import com.chatapp.chat.ForwardService.Destination;
import com.chatapp.chat.ThreadService.Thread;
import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Min;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Threads and forwards. Access is checked inside the services. */
@RestController
@RequestMapping("/api/v1/messages/{id}")
class ForwardController {

    /** One to five destinations, each a chat (conversation_id) or a person (user_id) plus its own client_id. */
    record ForwardRequest(List<Target> destinations) {
        record Target(UUID conversationId, UUID userId, UUID clientId) {}

        @AssertTrue
        boolean isUsable() {
            return destinations != null && !destinations.isEmpty() && destinations.size() <= ForwardService.MAX_DESTINATIONS
                    && destinations.stream().allMatch(t -> t != null && t.clientId() != null && (t.conversationId() == null) != (t.userId() == null));
        }
    }

    private final ForwardService forwards;
    private final ThreadService threads;

    ForwardController(ForwardService forwards, ThreadService threads) {
        this.forwards = forwards;
        this.threads = threads;
    }

    /** 201 when a copy was made now, 200 when every client_id was already saved. */
    @PostMapping("/forward")
    ResponseEntity<Api.Forwarded> forward(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @Valid @RequestBody ForwardRequest body) {
        var r = forwards.forward(UUID.fromString(jwt.getSubject()), id,
                body.destinations().stream().map(t -> new Destination(t.conversationId(), t.userId(), t.clientId())).toList());
        return ResponseEntity.status(r.created() ? HttpStatus.CREATED : HttpStatus.OK).body(new Api.Forwarded(r.messages()));
    }

    @GetMapping("/thread")
    Thread thread(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @RequestParam(defaultValue = "0") @Min(0) long after) {
        return threads.thread(UUID.fromString(jwt.getSubject()), id, after);
    }
}
