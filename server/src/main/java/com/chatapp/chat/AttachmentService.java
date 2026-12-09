package com.chatapp.chat;

import com.chatapp.chat.Message.Attachment;
import com.chatapp.storage.Storage;
import com.chatapp.storage.Storage.Probe;
import com.chatapp.text.Text;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/**
 * Files in chats. Upload: the server records the file as declared and hands out one-time upload links; the browser sends the
 * bytes straight to Storage. Send: the files are checked against what was really stored (size, type, first bytes) before a
 * message may take them. View: a short link, only for someone whose window holds the message (same rule as reading it).
 * Delete: the files go with the message unless another row still uses the same path (a forward shares it).
 */
@Service
class AttachmentService {

    /** How long a view link works. A link made before someone was removed keeps working until then, and no longer. */
    static final int LINK_SECONDS = 300;
    static final int MAX_PER_MESSAGE = 10;
    /** Uploads started and not yet in a message, per person. */
    static final int MAX_PENDING = 20;
    private static final Logger log = LoggerFactory.getLogger(AttachmentService.class);

    record UploadRequest(UUID conversationId, String fileName, String mimeType, Long sizeBytes, Integer width, Integer height,
            Integer durationMs, Thumbnail thumbnail) {}

    record Thumbnail(String mimeType, Long sizeBytes) {}

    /** uploadUrl: PUT the bytes there once, with Content-Type = the declared type. */
    record Upload(Attachment attachment, String uploadUrl, String thumbnailUploadUrl) {}

    record Link(String url, int expiresIn) {}

    private final JdbcClient db;
    private final Storage storage;

    AttachmentService(JdbcClient db, Storage storage) {
        this.db = db;
        this.storage = storage;
    }

    Upload start(UUID me, UploadRequest r) {
        if (r.conversationId() == null || r.fileName() == null || r.mimeType() == null || r.sizeBytes() == null) {
            throw bad("conversation_id, file_name, mime_type and size_bytes are required");
        }
        if (!Text.clean(r.fileName()) || r.fileName().isBlank()) {
            throw bad("Bad file name");
        }
        String kind = AttachmentRules.kindOf(r.mimeType());
        if (kind == null) {
            throw new ResponseStatusException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "file_type_not_allowed");
        }
        if (r.sizeBytes() < 1) {
            throw bad("Empty file");
        }
        if (r.sizeBytes() > AttachmentRules.MAX_BYTES) {
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "file_too_large");
        }
        if (r.thumbnail() != null && (r.thumbnail().mimeType() == null || r.thumbnail().sizeBytes() == null
                || !AttachmentRules.THUMBNAIL_TYPES.contains(r.thumbnail().mimeType()) || r.thumbnail().sizeBytes() < 1
                || r.thumbnail().sizeBytes() > AttachmentRules.MAX_THUMBNAIL_BYTES)) {
            throw bad("Bad thumbnail");
        }
        if (r.width() != null && r.width() < 1 || r.height() != null && r.height() < 1 || r.durationMs() != null && r.durationMs() < 0) {
            throw bad("Bad size or duration");
        }
        // Not a member: 404 like any chat; left: 403.
        Long left = db.sql("select coalesce(left_at_seq, -1) from public.conversation_members where conversation_id = :c and user_id = :u")
                .param("c", r.conversationId()).param("u", me).query(Long.class).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (left != -1) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You left this chat");
        }
        long pending = db.sql("select count(*) from public.attachments where uploaded_by = :u and message_id is null").param("u", me).query(Long.class).single();
        if (pending >= MAX_PENDING) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Too many unfinished uploads");
        }
        storage.ensureBucket(AttachmentRules.MAX_BYTES, AttachmentRules.types());
        UUID id = UUID.randomUUID();
        String path = me + "/" + id;
        String thumb = r.thumbnail() == null ? null : path + ".thumb";
        String name = AttachmentRules.cleanName(r.fileName());
        db.sql("""
                insert into public.attachments (id, uploaded_by, kind, path, thumbnail_path, file_name, mime_type, size_bytes, width, height, duration_ms)
                values (:id, :u, :kind, :path, :thumb, :name, :mime, :size, :w, :h, :d)""")
                .param("id", id).param("u", me).param("kind", kind).param("path", path).param("thumb", thumb).param("name", name)
                .param("mime", r.mimeType()).param("size", r.sizeBytes()).param("w", r.width()).param("h", r.height()).param("d", r.durationMs()).update();
        try {
            // The declared thumbnail type is not kept: verify() accepts any of the three image types, checked by their first bytes.
            return new Upload(new Attachment(id, kind, name, r.mimeType(), r.sizeBytes(), r.width(), r.height(), r.durationMs(), thumb != null),
                    storage.signedUploadUrl(path), thumb == null ? null : storage.signedUploadUrl(thumb));
        } catch (RuntimeException e) {
            db.sql("delete from public.attachments where id = :id").param("id", id).update();
            throw e;
        }
    }

    /**
     * Before a message takes these files: each must be the caller's own, not in a message yet, and what is stored must match what
     * was declared. A file that does not match is deleted. Runs before the chat lock (it talks to Storage).
     * 400 for an id that is not usable (not yours, unknown and used look the same), 409 when a file has not finished uploading.
     */
    void verify(UUID me, List<UUID> ids) {
        record Row(UUID id, String path, String thumb, String mime, long size) {}
        List<Row> rows = db.sql("select id, path, thumbnail_path, mime_type, size_bytes from public.attachments where id in (:ids) and uploaded_by = :u and message_id is null")
                .param("ids", ids).param("u", me)
                .query((rs, i) -> new Row(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getLong(5))).list();
        if (rows.size() != ids.size()) {
            throw bad("invalid_attachment");
        }
        for (Row r : rows) {
            Probe p = storage.probe(r.path()).orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT, "upload_incomplete"));
            boolean ok = p.size() == r.size() && AttachmentRules.bare(p.contentType()).equals(r.mime()) && AttachmentRules.looksLike(r.mime(), p.head());
            if (ok && r.thumb() != null) {
                Probe t = storage.probe(r.thumb()).orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT, "upload_incomplete"));
                String tt = AttachmentRules.bare(t.contentType());
                ok = t.size() <= AttachmentRules.MAX_THUMBNAIL_BYTES && AttachmentRules.THUMBNAIL_TYPES.contains(tt) && AttachmentRules.looksLike(tt, t.head());
            }
            if (!ok) {
                db.sql("delete from public.attachments where id = :id and message_id is null").param("id", r.id()).update();
                deleteFiles(List.of(r.path()), r.thumb());
                throw bad("attachment_mismatch");
            }
        }
    }

    /** Inside the send transaction: the files become the message's, or the whole send fails. */
    void claim(UUID message, UUID me, List<UUID> ids) {
        int n = db.sql("update public.attachments set message_id = :m where id in (:ids) and uploaded_by = :u and message_id is null")
                .param("m", message).param("ids", ids).param("u", me).update();
        if (n != ids.size()) {
            throw bad("invalid_attachment");
        }
    }

    /** The messages with their files filled in (erased messages show none). One query for the lot. */
    List<Message> withFiles(List<Message> messages) {
        List<UUID> ids = messages.stream().filter(m -> "media".equals(m.kind()) && m.deletedAt() == null).map(Message::id).toList();
        if (ids.isEmpty()) {
            return messages;
        }
        Map<UUID, List<Attachment>> by = new LinkedHashMap<>();
        db.sql("select message_id, id, kind, file_name, mime_type, size_bytes, width, height, duration_ms, thumbnail_path is not null from public.attachments where message_id in (:ids) order by created_at, id")
                .param("ids", ids).query((rs, i) -> {
                    by.computeIfAbsent(rs.getObject(1, UUID.class), k -> new ArrayList<>()).add(new Attachment(rs.getObject(2, UUID.class), rs.getString(3),
                            rs.getString(4), rs.getString(5), rs.getLong(6), rs.getObject(7, Integer.class), rs.getObject(8, Integer.class),
                            rs.getObject(9, Integer.class), rs.getBoolean(10)));
                    return 0;
                }).list();
        return messages.stream().map(m -> by.containsKey(m.id()) ? m.withAttachments(by.get(m.id())) : m).toList();
    }

    Message withFiles(Message m) {
        return withFiles(List.of(m)).get(0);
    }

    /**
     * A short link to the file, or to its thumbnail. One statement checks the caller's window on the message (Members.sees), so a
     * removal cannot slip in between. A file not yet in a message is its uploader's alone. Anything else, including a guessed id,
     * a message the caller may not see or an erased one, is 404.
     */
    Link link(UUID me, UUID id, boolean thumbnail) {
        record Row(String path, String thumb, String kind, String name) {}
        Row r = db.sql("select a.path, a.thumbnail_path, a.kind, a.file_name from public.attachments a"
                        + " left join public.messages x on x.id = a.message_id"
                        + " left join public.conversation_members me on me.conversation_id = x.conversation_id and me.user_id = :me"
                        + " where a.id = :id and ((a.message_id is null and a.uploaded_by = :me)"
                        + " or (x.deleted_at is null and me.user_id is not null and " + Members.sees("x.seq", "me") + "))")
                .param("me", me).param("id", id).query((rs, i) -> new Row(rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4))).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (thumbnail) {
            if (r.thumb() == null) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND);
            }
            return new Link(storage.signedDownloadUrl(r.thumb(), LINK_SECONDS, null), LINK_SECONDS);
        }
        return new Link(storage.signedDownloadUrl(r.path(), LINK_SECONDS, AttachmentRules.inline(r.kind()) ? null : AttachmentRules.cleanName(r.name())), LINK_SECONDS);
    }

    /**
     * Removes the files of an erased message: the rows, and each stored file that no other row uses (a forward shares its
     * path). Safe to repeat. If Storage fails the rows stay and the sweep tries again, so nothing is lost silently.
     */
    void purge(UUID message) {
        try {
            record Row(UUID id, String path, String thumb) {}
            List<Row> rows = db.sql("select id, path, thumbnail_path from public.attachments where message_id = :m").param("m", message)
                    .query((rs, i) -> new Row(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3))).list();
            if (rows.isEmpty()) {
                return;
            }
            List<UUID> mine = rows.stream().map(Row::id).toList();
            Set<String> paths = new LinkedHashSet<>();
            for (Row r : rows) {
                paths.add(r.path());
                if (r.thumb() != null) {
                    paths.add(r.thumb());
                }
            }
            List<String> shared = db.sql("select path from public.attachments where id not in (:mine) and path in (:p) union select thumbnail_path from public.attachments where id not in (:mine) and thumbnail_path in (:p)")
                    .param("mine", mine).param("p", paths).query(String.class).list();
            paths.removeAll(shared);
            // S4-2: a forward that copies a row of this message right now can race this delete; it must take the same lock or re-check.
            storage.delete(new ArrayList<>(paths));
            db.sql("delete from public.attachments where id in (:ids)").param("ids", mine).update();
        } catch (RuntimeException e) {
            log.warn("Could not remove the files of an erased message yet: {}", e.getClass().getSimpleName());
        }
    }

    /**
     * Every 15 minutes: uploads nobody put into a message for 24 hours (the upload link itself dies after 2), and the files of
     * erased messages whose removal failed earlier. Rows go first, so a send that claims a file at this moment wins cleanly.
     */
    @Scheduled(fixedDelay = 900_000, initialDelay = 120_000)
    void sweep() {
        try {
            record Gone(String path, String thumb) {}
            List<Gone> gone = db.sql("delete from public.attachments where message_id is null and created_at < now() - interval '24 hours' returning path, thumbnail_path")
                    .query((rs, i) -> new Gone(rs.getString(1), rs.getString(2))).list();
            for (Gone g : gone) {
                deleteFiles(List.of(g.path()), g.thumb());
            }
            for (UUID m : db.sql("select distinct a.message_id from public.attachments a join public.messages x on x.id = a.message_id where x.deleted_at is not null limit 100")
                    .query(UUID.class).list()) {
                purge(m);
            }
        } catch (RuntimeException e) {
            log.warn("Attachment sweep failed: {}", e.getClass().getSimpleName());
        }
    }

    /**
     * Every 6 hours: files in the bucket older than a day that no row names. They come from an upload link (good for 2 hours)
     * used after its message or upload was erased, or from a failed delete. A day is far past any link, so nothing in flight is hit.
     * Reads the whole bucket listing: fine for a class project; shortcut: upgrade to a database-side object list if it grows large.
     */
    @Scheduled(fixedDelay = 21_600_000, initialDelay = 300_000)
    void sweepStrayFiles() {
        try {
            java.time.Instant cutoff = java.time.Instant.now().minus(java.time.Duration.ofHours(24));
            List<String> stray = new ArrayList<>();
            for (int f = 0; ; f += 100) {
                List<Storage.Entry> folders = storage.list("", 100, f);
                for (Storage.Entry folder : folders) {
                    for (int o = 0; ; o += 100) {
                        List<Storage.Entry> files = storage.list(folder.name(), 100, o);
                        for (Storage.Entry file : files) {
                            String path = folder.name() + "/" + file.name();
                            if (!file.folder() && file.createdAt() != null && file.createdAt().isBefore(cutoff) && !db.sql(
                                    "select exists (select 1 from public.attachments where path = :p or thumbnail_path = :p) or exists (select 1 from public.conversations where avatar_path = :p)").param("p", path).query(Boolean.class).single()) {
                                stray.add(path);
                            }
                        }
                        if (files.size() < 100) {
                            break;
                        }
                    }
                }
                if (folders.size() < 100) {
                    break;
                }
            }
            for (int i = 0; i < stray.size(); i += 100) {
                storage.delete(stray.subList(i, Math.min(stray.size(), i + 100)));
            }
        } catch (RuntimeException e) {
            log.warn("Stray file sweep failed: {}", e.getClass().getSimpleName());
        }
    }

    private void deleteFiles(List<String> paths, String thumb) {
        List<String> all = new ArrayList<>(paths);
        if (thumb != null) {
            all.add(thumb);
        }
        try {
            storage.delete(all);
        } catch (RuntimeException e) {
            log.warn("Could not delete unused files: {}", e.getClass().getSimpleName());
        }
    }

    private static ResponseStatusException bad(String why) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, why);
    }
}
