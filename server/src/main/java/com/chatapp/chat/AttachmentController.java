package com.chatapp.chat;

import com.chatapp.chat.AttachmentService.Link;
import com.chatapp.chat.AttachmentService.Upload;
import com.chatapp.chat.AttachmentService.UploadRequest;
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
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** POST /uploads and GET /attachments/{id}. Access is checked in AttachmentService, from the user in the login token. */
@RestController
@RequestMapping("/api/v1")
class AttachmentController {

    private final AttachmentService attachments;

    AttachmentController(AttachmentService attachments) {
        this.attachments = attachments;
    }

    @PostMapping("/uploads")
    ResponseEntity<Upload> upload(@AuthenticationPrincipal Jwt jwt, @RequestBody UploadRequest body) {
        return ResponseEntity.status(HttpStatus.CREATED).cacheControl(CacheControl.noStore()).body(attachments.start(UUID.fromString(jwt.getSubject()), body));
    }

    @GetMapping("/attachments/{id}")
    ResponseEntity<Link> view(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @RequestParam(defaultValue = "false") boolean thumbnail) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(attachments.link(UUID.fromString(jwt.getSubject()), id, thumbnail));
    }
}
