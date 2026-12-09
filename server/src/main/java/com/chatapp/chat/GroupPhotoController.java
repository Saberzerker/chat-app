package com.chatapp.chat;

import com.chatapp.chat.AttachmentService.Link;
import com.chatapp.chat.GroupPhotoService.Request;
import com.chatapp.chat.GroupPhotoService.Upload;
import java.util.UUID;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** POST /group-photos (any logged-in user; the photo only counts once an admin attaches it) and GET /conversations/{id}/photo. */
@RestController
@RequestMapping("/api/v1")
class GroupPhotoController {

    private final GroupPhotoService photos;

    GroupPhotoController(GroupPhotoService photos) {
        this.photos = photos;
    }

    @PostMapping("/group-photos")
    ResponseEntity<Upload> upload(@AuthenticationPrincipal Jwt jwt, @RequestBody Request body) {
        return ResponseEntity.status(HttpStatus.CREATED).cacheControl(CacheControl.noStore()).body(photos.start(UUID.fromString(jwt.getSubject()), body));
    }

    @GetMapping("/conversations/{id}/photo")
    ResponseEntity<Link> view(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(photos.link(UUID.fromString(jwt.getSubject()), id));
    }
}
