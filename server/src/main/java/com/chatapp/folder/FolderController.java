package com.chatapp.folder;

import com.chatapp.folder.FolderService.All;
import com.chatapp.folder.FolderService.Folder;
import com.chatapp.text.Text;
import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Min;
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
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** A person's private folders and archive. The owner is always the user in the login token; the id in a path is never trusted on its own. */
@RestController
@RequestMapping("/api/v1")
class FolderController {

    record CreateRequest(String name) {
        @AssertTrue
        boolean isUsable() {
            return Text.usable(name, FolderService.MAX_NAME);
        }
    }

    /** At least one of the two. */
    record UpdateRequest(String name, @Min(0) Integer position) {
        @AssertTrue
        boolean isUsable() {
            return (name != null || position != null) && (name == null || Text.usable(name, FolderService.MAX_NAME));
        }
    }

    private final FolderService folders;

    FolderController(FolderService folders) {
        this.folders = folders;
    }

    /** Suggested filters (unread, groups, repos) first, then the person's own by position; plus how many chats are archived. */
    @GetMapping("/folders")
    All list(@AuthenticationPrincipal Jwt jwt) {
        return folders.list(me(jwt));
    }

    /** 201; 409 at 20 folders. */
    @PostMapping("/folders")
    ResponseEntity<Folder> create(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody CreateRequest body) {
        return ResponseEntity.status(HttpStatus.CREATED).body(folders.create(me(jwt), body.name()));
    }

    @PatchMapping("/folders/{id}")
    Folder update(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @Valid @RequestBody UpdateRequest body) {
        return folders.update(me(jwt), id, body.name(), body.position());
    }

    /** Only the folder goes; its chats stay. */
    @DeleteMapping("/folders/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        folders.delete(me(jwt), id);
    }

    @PutMapping("/folders/{id}/conversations/{convId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void add(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @PathVariable UUID convId) {
        folders.setChat(me(jwt), id, convId, true);
    }

    @DeleteMapping("/folders/{id}/conversations/{convId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void remove(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @PathVariable UUID convId) {
        folders.setChat(me(jwt), id, convId, false);
    }

    /** 204 also when it was already archived. 404 for a chat the caller is not in. */
    @PutMapping("/conversations/{id}/archive")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void archive(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        folders.archive(me(jwt), id, true);
    }

    @DeleteMapping("/conversations/{id}/archive")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void unarchive(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        folders.archive(me(jwt), id, false);
    }

    /** Body optional: {"until": ISO time in the future}; none = until unmuted. 204 also when already so. 404 for a chat the caller is not in. */
    record MuteRequest(java.time.Instant until) {
        @AssertTrue
        boolean isUsable() {
            return until == null || until.isAfter(java.time.Instant.now());
        }
    }

    @PutMapping("/conversations/{id}/mute")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void mute(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @Valid @RequestBody(required = false) MuteRequest body) {
        folders.mute(me(jwt), id, true, body == null ? null : body.until());
    }

    @DeleteMapping("/conversations/{id}/mute")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void unmute(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        folders.mute(me(jwt), id, false, null);
    }

    private static UUID me(Jwt jwt) {
        return UUID.fromString(jwt.getSubject());
    }
}
