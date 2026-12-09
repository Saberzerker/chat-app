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
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/** 1-1 and group chats, and text messages. Access is checked inside the services, from the user in the login token. */
@RestController
@RequestMapping("/api/v1/conversations")
class ChatController {

    /**
     * type "direct" needs user_id; type "group" needs name and user_ids (up to MAX_ADD others; may be empty), history_open is optional.
     * type "repo" needs repo_url (a github.com link to a public repo); history_open is optional. description and photo_id are optional for a group.
     */
    record StartRequest(String type, UUID userId, String name, List<UUID> userIds, Boolean historyOpen, String repoUrl, String description, UUID photoId) {
        @AssertTrue
        boolean isUsable() {
            return switch (type == null ? "" : type) {
                case "direct" -> userId != null;
                case "group" -> Text.usable(name, GroupService.MAX_NAME) && descriptionOk(description) && userIds != null && (userIds.isEmpty() || validIds(userIds));
                case "repo" -> repoUrl != null && !repoUrl.isBlank() && repoUrl.length() <= 2048;
                default -> false;
            };
        }
    }

    static boolean validIds(List<UUID> ids) {
        return ids != null && !ids.isEmpty() && ids.size() <= GroupService.MAX_ADD && !ids.contains(null);
    }

    static final int MAX_DESCRIPTION = 200;

    static boolean descriptionOk(String d) {
        return d == null || Text.clean(d) && d.codePointCount(0, d.length()) <= MAX_DESCRIPTION;
    }

    /** At least one field. A name, when given, is checked like any text; description "" clears it; photo_id (from POST /group-photos) or remove_photo, not both. */
    record UpdateRequest(String name, Boolean historyOpen, String description, UUID photoId, Boolean removePhoto) {
        @AssertTrue
        boolean isUsable() {
            return (name != null || historyOpen != null || description != null || photoId != null || removePhoto != null)
                    && (name == null || Text.usable(name, GroupService.MAX_NAME)) && descriptionOk(description) && !(photoId != null && removePhoto != null);
        }
    }

    record AddRequest(List<UUID> userIds) {
        @AssertTrue
        boolean isUsable() {
            return validIds(userIds);
        }
    }

    record RoleRequest(String role) {
        @AssertTrue
        boolean isUsable() {
            return "admin".equals(role) || "member".equals(role);
        }
    }

    /** Text, or files (attachment_ids from POST /uploads, text then optional as a caption), or both. reply_to_id: quote that message. */
    record SendRequest(@NotNull UUID clientId, String content, List<UUID> attachmentIds, UUID replyToId) {
        @AssertTrue
        boolean isContentUsable() {
            boolean files = attachmentIds != null && !attachmentIds.isEmpty();
            return files && content == null || Text.usable(content, MessageService.MAX_TEXT);
        }
    }

    /** At least one of the two, each a whole number from 0. A value past the newest visible message is cut to it. */
    record ReceiptRequest(@Min(0) Long deliveredSeq, @Min(0) Long readSeq) {
        @AssertTrue
        boolean isUsable() {
            return deliveredSeq != null || readSeq != null;
        }
    }

    record TypingRequest(@NotNull Boolean isTyping) {}

    /** limit defaults to 50 (max 50), offset to 0. */
    record SearchRequest(String query, Integer limit, Integer offset) {}

    private final TypingService typing;
    private final ConversationService conversations;
    private final MessageService messages;
    private final GroupService groups;
    private final SearchService search;
    private final GroupPhotoService photos;
    private final ReceiptService receipts;
    private final RepoRoomService repoRooms;

    ChatController(ConversationService conversations, MessageService messages, GroupService groups, ReceiptService receipts, TypingService typing,
            GroupPhotoService photos, SearchService search, RepoRoomService repoRooms) {
        this.search = search;
        this.photos = photos;
        this.typing = typing;
        this.receipts = receipts;
        this.repoRooms = repoRooms;
        this.conversations = conversations;
        this.messages = messages;
        this.groups = groups;
    }

    @GetMapping
    List<ListItem> list(@AuthenticationPrincipal Jwt jwt, @RequestParam(required = false) String folder, @RequestParam(required = false) Boolean archived) {
        return conversations.list(me(jwt), folder, archived);
    }

    /** A 1-1: 201 for a new chat, 200 when it already existed. A group or a repo room: always 201 and always a new one. */
    @PostMapping
    ResponseEntity<Conversation> start(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody StartRequest body) {
        if ("group".equals(body.type())) {
            String photo = body.photoId() == null ? null : photos.verify(me(jwt), body.photoId());
            return ResponseEntity.status(HttpStatus.CREATED)
                    .body(groups.create(me(jwt), body.name(), body.userIds(), Boolean.TRUE.equals(body.historyOpen()), body.description(), photo));
        }
        if ("repo".equals(body.type())) {
            return ResponseEntity.status(HttpStatus.CREATED).body(repoRooms.create(me(jwt), body.repoUrl(), Boolean.TRUE.equals(body.historyOpen())));
        }
        Started s = conversations.startDirect(me(jwt), body.userId());
        return ResponseEntity.status(s.created() ? HttpStatus.CREATED : HttpStatus.OK).body(s.conversation());
    }

    @GetMapping("/{id}")
    Conversation get(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        return conversations.get(me(jwt), id);
    }

    /** Admin only. Same values change nothing. */
    @PatchMapping("/{id}")
    Conversation update(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @Valid @RequestBody UpdateRequest body) {
        String photo = body.photoId() == null ? null : photos.verify(me(jwt), body.photoId());
        return groups.update(me(jwt), id, body.name(), body.historyOpen(), body.description(), photo, Boolean.TRUE.equals(body.removePhoto()));
    }

    /** Admin only. People already in are skipped; answers with the chat as it is now. */
    @PostMapping("/{id}/members")
    Conversation add(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @Valid @RequestBody AddRequest body) {
        return groups.add(me(jwt), id, body.userIds());
    }

    /** Admin only: make or remove an admin. */
    @PatchMapping("/{id}/members/{userId}")
    Conversation role(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @PathVariable UUID userId, @Valid @RequestBody RoleRequest body) {
        return groups.setRole(me(jwt), id, userId, body.role());
    }

    /** "Delete chat" for the caller only (a group or repo room is left first). 204, also when repeated; 404 not a member. */
    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void deleteForMe(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        groups.deleteForMe(me(jwt), id);
    }

    /** Leave (your own id) or remove someone (admin). 204 also when they were already gone. */
    @DeleteMapping("/{id}/members/{userId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void remove(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @PathVariable UUID userId) {
        groups.remove(me(jwt), id, userId);
    }

    @GetMapping("/{id}/messages")
    Page messages(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
            @RequestParam(required = false) @Min(0) Long before, @RequestParam(required = false) @Min(0) Long after,
            @RequestParam(required = false) @Min(0) Long around) {
        if ((before != null ? 1 : 0) + (after != null ? 1 : 0) + (around != null ? 1 : 0) > 1) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Use only one of before, after, around");
        }
        return messages.page(me(jwt), id, before, after, around);
    }

    /** 201 when saved now, 200 when this client_id was already saved (the original message is returned). */
    @PostMapping("/{id}/messages")
    ResponseEntity<Message> send(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @Valid @RequestBody SendRequest body) {
        Sent s = messages.send(me(jwt), id, body.clientId(), body.content(), body.attachmentIds(), body.replyToId());
        return ResponseEntity.status(s.created() ? HttpStatus.CREATED : HttpStatus.OK).body(s.message());
    }

    /** Raises the caller's delivered and/or read cursor; answers with both as stored. 403 once the caller left. */
    @PutMapping("/{id}/receipts")
    Api.Cursors receipts(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @Valid @RequestBody ReceiptRequest body) {
        return receipts.update(me(jwt), id, body.deliveredSeq(), body.readSeq());
    }

    /** Relays "is typing" to the chat's other members over Realtime. 204 also when a repeat was dropped. 404 not a member, 403 left. */
    @PostMapping("/{id}/typing")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void typing(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @Valid @RequestBody TypingRequest body) {
        typing.typing(me(jwt), id, body.isTyping());
    }

    /** Words are prefixes, newest first. 400 empty or too long, 404 not a member, 504 busy or too slow. A left member searches what they could see. */
    @PostMapping("/{id}/search")
    Api.SearchResult search(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @RequestBody SearchRequest body) {
        return search.search(me(jwt), id, body.query(), body.limit() == null ? SearchService.MAX_LIMIT : body.limit(), body.offset() == null ? 0 : body.offset());
    }

    private static UUID me(Jwt jwt) {
        return UUID.fromString(jwt.getSubject());
    }
}
