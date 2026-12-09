package com.chatapp.chat;

import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.support.LocalSupabase;
import com.chatapp.support.StorageTestApi;
import com.chatapp.support.SupabaseTestUsers.User;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.springframework.test.web.servlet.ResultActions;
import tools.jackson.databind.JsonNode;

/** Helpers for the file tests. Files a test stores are removed from Storage at the end. */
abstract class AttachmentTestBase extends ChatTestBase {

    static final List<String> storedPaths = new ArrayList<>();
    static final byte[] PNG = bytes(0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12);
    static final byte[] PDF = "%PDF-1.4 fake".getBytes();
    static final byte[] HTML = "<html><script>alert(1)</script></html>".getBytes();

    @AfterAll
    static void removeStoredFiles() {
        StorageTestApi.delete(storedPaths);
    }

    static byte[] bytes(int... v) {
        byte[] b = new byte[v.length];
        for (int i = 0; i < v.length; i++) {
            b[i] = (byte) v[i];
        }
        return b;
    }

    static String chatUrl(UUID chat) {
        return "/api/v1/conversations/" + chat;
    }

    ResultActions startUpload(User u, UUID chat, String name, String mime, long size) throws Exception {
        return postAs(u, "/api/v1/uploads", json(Map.of("conversation_id", chat, "file_name", name, "mime_type", mime, "size_bytes", size)));
    }

    /** Declares and uploads a file for real; returns its attachment id. */
    UUID upload(User u, UUID chat, String name, String mime, byte[] content) throws Exception {
        JsonNode up = body(startUpload(u, chat, name, mime, content.length).andExpect(status().isCreated()));
        UUID id = UUID.fromString(up.get("attachment").get("id").asString());
        storedPaths.add(u.id() + "/" + id);
        var res = StorageTestApi.put(up.get("upload_url").asString(), mime, content);
        if (res.statusCode() != 200) {
            throw new IllegalStateException("Upload to Storage gave " + res.statusCode() + ": " + res.body());
        }
        return id;
    }

    ResultActions sendFiles(User u, UUID chat, String caption, UUID... ids) throws Exception {
        Map<String, Object> m = new java.util.HashMap<>(Map.of("client_id", UUID.randomUUID(), "attachment_ids", List.of(ids)));
        if (caption != null) {
            m.put("content", caption);
        }
        return postAs(u, chatUrl(chat) + "/messages", json(m));
    }

    /** A message with a file row made straight in the database (no Storage involved), for the denial tests. */
    UUID messageWithFile(User sender, UUID chat) throws Exception {
        UUID msg = UUID.fromString(body(send(sender, chat, "photo").andExpect(status().isCreated())).get("id").asString());
        UUID file = UUID.randomUUID();
        LocalSupabase.exec("update public.messages set kind = 'media' where id = ?", msg);
        LocalSupabase.exec("insert into public.attachments (id, uploaded_by, message_id, kind, path, file_name, mime_type, size_bytes) values (?, ?, ?, 'image', ?, 'a.png', 'image/png', 20)",
                file, sender.id(), msg, sender.id() + "/" + file);
        return file;
    }

    /** An upload row made straight in the database. */
    UUID pendingRow(User uploader) {
        UUID file = UUID.randomUUID();
        LocalSupabase.exec("insert into public.attachments (id, uploaded_by, kind, path, file_name, mime_type, size_bytes) values (?, ?, 'image', ?, 'a.png', 'image/png', 20)",
                file, uploader.id(), uploader.id() + "/" + file);
        return file;
    }

    UUID group(User admin, boolean historyOpen, User... others) throws Exception {
        List<UUID> ids = new ArrayList<>();
        for (User o : others) {
            ids.add(o.id());
        }
        var r = postAs(admin, "/api/v1/conversations", json(Map.of("type", "group", "name", "G", "user_ids", ids, "history_open", historyOpen)));
        return UUID.fromString(body(r.andExpect(status().isCreated())).get("id").asString());
    }
}
