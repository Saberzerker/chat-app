package com.chatapp.chat;

import com.chatapp.chat.Api.Changes;
import com.chatapp.text.Text;
import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Min;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Edit, erase, and "what changed since" for messages. Access is checked inside MessageChangeService. */
@RestController
@RequestMapping("/api/v1")
class MessageController {

    /** Same text rules as sending. */
    record EditRequest(String content) {
        @AssertTrue
        boolean isContentUsable() {
            return Text.usable(content, MessageService.MAX_TEXT);
        }
    }

    private final MessageChangeService changes;

    MessageController(MessageChangeService changes) {
        this.changes = changes;
    }

    @PatchMapping("/messages/{id}")
    Message edit(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @Valid @RequestBody EditRequest body) {
        return changes.edit(UUID.fromString(jwt.getSubject()), id, body.content());
    }

    @DeleteMapping("/messages/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        changes.delete(UUID.fromString(jwt.getSubject()), id);
    }

    @GetMapping("/conversations/{id}/changes")
    Changes changes(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @RequestParam @Min(0) long since) {
        return changes.changes(UUID.fromString(jwt.getSubject()), id, since);
    }
}
