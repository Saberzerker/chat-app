package com.chatapp.chat;

import com.chatapp.chat.Api.Conversation;
import com.chatapp.chat.Api.ListItem;
import com.chatapp.chat.Api.Page;
import com.chatapp.chat.Api.Sent;
import com.chatapp.chat.Api.Started;
import com.chatapp.text.Text;
import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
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
import org.springframework.web.server.ResponseStatusException;

/** 1-1 chats and text messages. Access is checked inside the services, from the user in the login token. */
@RestController
@RequestMapping("/api/v1/conversations")
class ChatController {

    record StartRequest(@NotNull UUID userId, String type) {
        @AssertTrue
        boolean isDirect() {
            return "direct".equals(type);
        }
    }

    record SendRequest(@NotNull UUID clientId, String content) {
        @AssertTrue
        boolean isContentUsable() {
            return Text.usable(content, MessageService.MAX_TEXT);
        }
    }

    private final ConversationService conversations;
    private final MessageService messages;

    ChatController(ConversationService conversations, MessageService messages) {
        this.conversations = conversations;
        this.messages = messages;
    }

    @GetMapping
    List<ListItem> list(@AuthenticationPrincipal Jwt jwt) {
        return conversations.list(me(jwt));
    }

    /** 201 for a new chat, 200 when it already existed. */
    @PostMapping
    ResponseEntity<Conversation> start(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody StartRequest body) {
        Started s = conversations.startDirect(me(jwt), body.userId());
        return ResponseEntity.status(s.created() ? HttpStatus.CREATED : HttpStatus.OK).body(s.conversation());
    }

    @GetMapping("/{id}")
    Conversation get(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        return conversations.get(me(jwt), id);
    }

    @GetMapping("/{id}/messages")
    Page messages(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
            @RequestParam(required = false) @Min(0) Long before, @RequestParam(required = false) @Min(0) Long after) {
        if (before != null && after != null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Use before or after, not both");
        }
        return messages.page(me(jwt), id, before, after);
    }

    /** 201 when saved now, 200 when this client_id was already saved (the original message is returned). */
    @PostMapping("/{id}/messages")
    ResponseEntity<Message> send(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @Valid @RequestBody SendRequest body) {
        Sent s = messages.send(me(jwt), id, body.clientId(), body.content());
        return ResponseEntity.status(s.created() ? HttpStatus.CREATED : HttpStatus.OK).body(s.message());
    }

    private static UUID me(Jwt jwt) {
        return UUID.fromString(jwt.getSubject());
    }
}
