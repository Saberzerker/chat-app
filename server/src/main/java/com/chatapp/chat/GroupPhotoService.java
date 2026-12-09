package com.chatapp.chat;

import com.chatapp.storage.Storage;
import com.chatapp.storage.Storage.Probe;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/**
 * Group photos. Same idea as attachments: the browser PUTs the bytes straight to Storage at {@code <uploader id>/<photo id>} (the
 * stray-file sweep knows that layout), then names the photo_id when it creates or edits the group; the stored file is checked
 * (size, image type, first bytes) before it is used. Viewing: a short link for current members only.
 */
@Service
class GroupPhotoService {

    static final long MAX_BYTES = 2L * 1024 * 1024;
    private static final Set<String> TYPES = Set.of("image/jpeg", "image/png", "image/webp");
    private static final Logger log = LoggerFactory.getLogger(GroupPhotoService.class);

    record Request(String mimeType, Long sizeBytes) {}

    record Upload(UUID photoId, String uploadUrl) {}

    private final JdbcClient db;
    private final Storage storage;

    GroupPhotoService(JdbcClient db, Storage storage) {
        this.db = db;
        this.storage = storage;
    }

    Upload start(UUID me, Request r) {
        if (r == null || r.mimeType() == null || r.sizeBytes() == null || !TYPES.contains(r.mimeType()) || r.sizeBytes() < 1) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "mime_type (jpeg, png or webp) and size_bytes are required");
        }
        if (r.sizeBytes() > MAX_BYTES) {
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "file_too_large");
        }
        storage.ensureBucket(AttachmentRules.MAX_BYTES, AttachmentRules.types());
        UUID id = UUID.randomUUID();
        return new Upload(id, storage.signedUploadUrl(me + "/" + id));
    }

    /** The path of the caller's own finished upload, ready to store. 400 if unusable or already a group's photo (the file is deleted if it is not an image), 409 if not uploaded yet. Runs before any chat lock. */
    String verify(UUID me, UUID photoId) {
        String path = me + "/" + photoId;
        Probe p = storage.probe(path).orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT, "upload_incomplete"));
        String type = AttachmentRules.bare(p.contentType());
        if (p.size() > MAX_BYTES || !TYPES.contains(type) || !AttachmentRules.looksLike(type, p.head())) {
            delete(path);
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalid_photo");
        }
        if (db.sql("select exists (select 1 from public.conversations where avatar_path = :p) or exists (select 1 from public.attachments where path = :p)")
                .param("p", path).query(Boolean.class).single()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalid_photo");
        }
        return path;
    }

    /** 404 for anyone not in the group now, and for a group without a photo. */
    AttachmentService.Link link(UUID me, UUID chat) {
        String path = db.sql("select c.avatar_path from public.conversations c join public.conversation_members m on m.conversation_id = c.id"
                + " where c.id = :c and m.user_id = :u and m.left_at_seq is null and c.avatar_path is not null")
                .param("c", chat).param("u", me).query(String.class).optional().orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        return new AttachmentService.Link(storage.signedDownloadUrl(path, AttachmentService.LINK_SECONDS, null), AttachmentService.LINK_SECONDS);
    }

    /** Best effort: if it fails the stray-file sweep removes the file later. */
    void delete(String path) {
        try {
            storage.delete(List.of(path));
        } catch (RuntimeException e) {
            log.warn("Could not delete a group photo: {}", e.getClass().getSimpleName());
        }
    }
}
