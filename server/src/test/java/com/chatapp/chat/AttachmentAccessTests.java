package com.chatapp.chat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.support.LocalSupabase;
import com.chatapp.support.SupabaseTestUsers.User;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** Who may start an upload, ask for a link or put a file in a message. Every refusal here happens before Storage is asked anything. */
class AttachmentAccessTests extends AttachmentTestBase {

    @Test
    void anUploadNeedsALogin() throws Exception {
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/v1/uploads").contentType("application/json").content("{}"))
                .andExpect(status().isUnauthorized());
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/api/v1/attachments/" + UUID.randomUUID())).andExpect(status().isUnauthorized());
    }

    @Test
    void onlyChatMembersMayStartAnUpload() throws Exception {
        User a = user(), b = user(), stranger = user();
        UUID chat = startChat(a, b);
        startUpload(stranger, chat, "a.png", "image/png", 10).andExpect(status().isNotFound());
        startUpload(a, UUID.randomUUID(), "a.png", "image/png", 10).andExpect(status().isNotFound());
        assertThat(LocalSupabase.count("select count(*) from public.attachments where uploaded_by = ?", stranger.id())).isZero();
    }

    @Test
    void someoneWhoLeftCannotUpload() throws Exception {
        User a = user(), b = user(), c = user();
        UUID chat = group(a, true, b, c);
        deleteAs(c, chatUrl(chat) + "/members/" + c.id()).andExpect(status().isNoContent());
        startUpload(c, chat, "a.png", "image/png", 10).andExpect(status().isForbidden());
    }

    @Test
    void wrongTypesAndSizesAreRefusedBeforeAnythingIsStored() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        for (String bad : new String[] {"image/svg+xml", "text/html", "application/javascript", "application/octet-stream", "image/png; x=1", "IMAGE/PNG"}) {
            startUpload(a, chat, "x", bad, 10).andExpect(status().isUnsupportedMediaType());
        }
        startUpload(a, chat, "big.mp4", "video/mp4", AttachmentRules.MAX_BYTES + 1).andExpect(status().isPayloadTooLarge());
        startUpload(a, chat, "empty.png", "image/png", 0).andExpect(status().isBadRequest());
        startUpload(a, chat, "neg.png", "image/png", -5).andExpect(status().isBadRequest());
        startUpload(a, chat, "  ", "image/png", 5).andExpect(status().isBadRequest());
        postAs(a, "/api/v1/uploads", json(Map.of("conversation_id", chat, "file_name", "a.png"))).andExpect(status().isBadRequest());
        postAs(a, "/api/v1/uploads", json(Map.of("conversation_id", chat, "file_name", "a.png", "mime_type", "image/png", "size_bytes", 5,
                "thumbnail", Map.of("mime_type", "text/html", "size_bytes", 5)))).andExpect(status().isBadRequest());
        postAs(a, "/api/v1/uploads", json(Map.of("conversation_id", chat, "file_name", "a.png", "mime_type", "image/png", "size_bytes", 5,
                "thumbnail", Map.of("mime_type", "image/jpeg", "size_bytes", AttachmentRules.MAX_THUMBNAIL_BYTES + 1)))).andExpect(status().isBadRequest());
        assertThat(LocalSupabase.count("select count(*) from public.attachments where uploaded_by = ?", a.id())).isZero();
    }

    @Test
    void anUploaderCannotPileUpUnfinishedUploads() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        for (int i = 0; i < AttachmentService.MAX_PENDING; i++) {
            pendingRow(a);
        }
        startUpload(a, chat, "a.png", "image/png", 10).andExpect(status().isTooManyRequests());
        startUpload(b, chat, "a.png", "image/png", 10); // someone else is not held up (may fail only if Storage is off)
    }

    @Test
    void aStrangerGuessingAnAttachmentIdGetsNotFound() throws Exception {
        User a = user(), b = user(), stranger = user();
        UUID chat = startChat(a, b);
        UUID file = messageWithFile(a, chat);
        getAs(stranger, "/api/v1/attachments/" + file).andExpect(status().isNotFound());
        getAs(stranger, "/api/v1/attachments/" + file + "?thumbnail=true").andExpect(status().isNotFound());
        // Same answer as an id that does not exist: no way to tell them apart.
        getAs(stranger, "/api/v1/attachments/" + UUID.randomUUID()).andExpect(status().isNotFound());
    }

    @Test
    void anUploadNotYetInAMessageIsOnlyItsUploaders() throws Exception {
        User a = user(), b = user();
        startChat(a, b);
        UUID file = pendingRow(a);
        getAs(b, "/api/v1/attachments/" + file).andExpect(status().isNotFound());
    }

    @Test
    void aNewMemberCannotOpenFilesFromBeforeTheyJoinedWhenHistoryIsClosed() throws Exception {
        User a = user(), b = user(), late = user();
        UUID chat = group(a, false, b);
        UUID file = messageWithFile(a, chat);
        postAs(a, chatUrl(chat) + "/members", json(Map.of("user_ids", List.of(late.id())))).andExpect(status().isOk());
        getAs(late, "/api/v1/attachments/" + file).andExpect(status().isNotFound());
    }

    @Test
    void aMemberWhoWasRemovedCannotOpenFilesSentAfterTheyLeft() throws Exception {
        User a = user(), b = user(), c = user();
        UUID chat = group(a, true, b, c);
        deleteAs(c, chatUrl(chat) + "/members/" + c.id()).andExpect(status().isNoContent());
        UUID later = messageWithFile(a, chat);
        getAs(c, "/api/v1/attachments/" + later).andExpect(status().isNotFound());
    }

    @Test
    void anErasedMessagesFilesCannotBeOpened() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID file = messageWithFile(a, chat);
        UUID msg = UUID.fromString(LocalSupabase.query("select message_id::text from public.attachments where id = ?", file));
        deleteAs(a, "/api/v1/messages/" + msg).andExpect(status().isNoContent());
        getAs(a, "/api/v1/attachments/" + file).andExpect(status().isNotFound());
        getAs(b, "/api/v1/attachments/" + file).andExpect(status().isNotFound());
    }

    @Test
    void aMessageMayNotTakeSomeoneElsesOrUnknownFilesAndNothingIsSent() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID bobs = pendingRow(b);
        sendFiles(a, chat, null, bobs).andExpect(status().isBadRequest());
        sendFiles(a, chat, null, UUID.randomUUID()).andExpect(status().isBadRequest());
        sendFiles(a, chat, "x", bobs, bobs).andExpect(status().isBadRequest());
        // Already inside a message: not usable again.
        UUID inUse = messageWithFile(a, chat);
        sendFiles(a, chat, null, inUse).andExpect(status().isBadRequest());
        postAs(a, chatUrl(chat) + "/messages", json(Map.of("client_id", UUID.randomUUID(), "attachment_ids", List.of()))).andExpect(status().isBadRequest());
        List<UUID> many = java.util.stream.Stream.generate(UUID::randomUUID).limit(AttachmentService.MAX_PER_MESSAGE + 1).toList();
        sendFiles(a, chat, null, many.toArray(UUID[]::new)).andExpect(status().isBadRequest());
        // Bob's upload is untouched and still his.
        assertThat(LocalSupabase.count("select count(*) from public.attachments where id = ? and message_id is null and uploaded_by = ?", bobs, b.id())).isEqualTo(1);
        assertThat(messageCount(chat)).isEqualTo(1); // only the helper's own message
    }

    @Test
    void aMemberOfAnotherChatCannotSendFilesIntoThisOne() throws Exception {
        User a = user(), b = user(), stranger = user();
        UUID chat = startChat(a, b);
        UUID mine = pendingRow(stranger);
        sendFiles(stranger, chat, null, mine).andExpect(status().isNotFound());
        assertThat(LocalSupabase.count("select count(*) from public.attachments where id = ? and message_id is null", mine)).isEqualTo(1);
    }
}
