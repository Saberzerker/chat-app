package com.chatapp.chat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.support.LocalSupabase;
import com.chatapp.support.StorageTestApi;
import com.chatapp.support.SupabaseTestUsers.User;
import java.net.URI;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.beans.factory.annotation.Autowired;
import tools.jackson.databind.JsonNode;

/** Files against the REAL local Storage (switched on in supabase/config.toml). Nothing here is faked. */
class AttachmentStorageTests extends AttachmentTestBase {

    /** The test default is a fake address and key; these tests talk to the real local Storage. */
    @DynamicPropertySource
    static void realSupabase(DynamicPropertyRegistry r) {
        r.add("app.supabase-url", () -> LocalSupabase.API_URL);
        r.add("app.supabase-secret-key", () -> LocalSupabase.SECRET_KEY);
    }

    @Autowired
    AttachmentService attachments;

    private String pathOf(UUID file) {
        return LocalSupabase.query("select path from public.attachments where id = ?", file);
    }

    private String link(User u, UUID file, String query) throws Exception {
        return body(getAs(u, "/api/v1/attachments/" + file + query).andExpect(status().isOk())).get("url").asString();
    }

    private UUID sentFile(User sender, UUID chat, String name, String mime, byte[] content) throws Exception {
        UUID file = upload(sender, chat, name, mime, content);
        sendFiles(sender, chat, null, file).andExpect(status().isCreated());
        return file;
    }

    private UUID messageOf(UUID file) {
        return UUID.fromString(LocalSupabase.query("select message_id::text from public.attachments where id = ?", file));
    }

    @Test
    void aFileGoesFromUploadToMessageToTheOtherMember() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID file = upload(a, chat, "cat.png", "image/png", PNG);
        var sent = body(sendFiles(a, chat, "look", file).andExpect(status().isCreated()));
        assertThat(sent.get("kind").asString()).isEqualTo("media");
        assertThat(sent.get("content").asString()).isEqualTo("look");
        JsonNode att = sent.get("attachments").get(0);
        assertThat(att.get("id").asString()).isEqualTo(file.toString());
        assertThat(att.get("file_name").asString()).isEqualTo("cat.png");
        assertThat(att.get("size_bytes").asLong()).isEqualTo(PNG.length);
        assertThat(att.has("path")).isFalse();
        // Bob sees the file in his page, and may open it.
        JsonNode page = body(getAs(b, chatUrl(chat) + "/messages").andExpect(status().isOk()));
        assertThat(page.get("messages").get(0).get("attachments").get(0).get("id").asString()).isEqualTo(file.toString());
        var res = StorageTestApi.get(link(b, file, ""));
        assertThat(res.statusCode()).isEqualTo(200);
        assertThat(res.body()).isEqualTo(PNG);
        assertThat(res.headers().firstValue("Content-Type").orElse("")).startsWith("image/png");
        assertThat(res.headers().firstValue("Content-Disposition").orElse("")).doesNotContain("attachment");
        // A retry of the same send gives the same message (200), files included.
        UUID clientId = UUID.fromString(sent.get("client_id").asString());
        var again = postAs(a, chatUrl(chat) + "/messages", json(Map.of("client_id", clientId, "attachment_ids", List.of(file))));
        assertThat(body(again.andExpect(status().isOk())).get("attachments").get(0).get("id").asString()).isEqualTo(file.toString());
    }

    /** Local Storage sends no nosniff header, so this runs only with CHECK_NOSNIFF=1 (the live site is checked by hand once per stage). */
    @Test
    void imagesAreServedWithNosniff() throws Exception {
        org.junit.jupiter.api.Assumptions.assumeTrue("1".equals(System.getenv("CHECK_NOSNIFF")),
                "nosniff not checked locally: local Storage doesn't send it");
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID file = sentFile(a, chat, "cat.png", "image/png", PNG);
        var res = StorageTestApi.get(link(b, file, ""));
        assertThat(res.headers().firstValue("X-Content-Type-Options").orElse("")).isEqualToIgnoringCase("nosniff");
    }

    @Test
    void documentsAreServedAsDownloadsWithASafeName() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID file = sentFile(a, chat, "../../x\"y;.pdf", "application/pdf", PDF);
        var res = StorageTestApi.get(link(b, file, ""));
        String disposition = res.headers().firstValue("Content-Disposition").orElse("");
        assertThat(disposition).startsWith("attachment");
        assertThat(disposition).doesNotContain("..").doesNotContain("/").doesNotContain("x\"y");
        assertThat(res.headers().firstValue("Content-Type").orElse("")).startsWith("application/pdf");
    }

    @Test
    void aTextFileHoldingAPageIsServedAsPlainTextDownload() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID file = sentFile(a, chat, "page.txt", "text/plain", HTML);
        var res = StorageTestApi.get(link(b, file, ""));
        assertThat(res.headers().firstValue("Content-Type").orElse("")).startsWith("text/plain");
        assertThat(res.headers().firstValue("Content-Disposition").orElse("")).startsWith("attachment");
    }

    @Test
    void aLinkLastsFiveMinutesAtMost() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID file = sentFile(a, chat, "a.png", "image/png", PNG);
        String url = link(b, file, "");
        String token = java.util.Arrays.stream(URI.create(url).getRawQuery().split("&")).filter(p -> p.startsWith("token=")).findFirst().orElseThrow().substring(6);
        long exp = LocalSupabase.JSON.readTree(new String(Base64.getUrlDecoder().decode(token.split("\\.")[1]))).get("exp").asLong();
        assertThat(exp).isBetween(Instant.now().getEpochSecond(), Instant.now().getEpochSecond() + AttachmentService.LINK_SECONDS + 10);
        assertThat(body(getAs(b, "/api/v1/attachments/" + file)).get("expires_in").asInt()).isEqualTo(AttachmentService.LINK_SECONDS);
    }

    @Test
    void aLinkMadeBeforeRemovalDiesWithinMinutesAndNoNewOneIsGivenForLaterFiles() throws Exception {
        User a = user(), b = user(), c = user();
        UUID chat = group(a, true, b, c);
        UUID before = sentFile(a, chat, "a.png", "image/png", PNG);
        String madeEarlier = link(c, before, "");
        deleteAs(a, chatUrl(chat) + "/members/" + c.id()).andExpect(status().isNoContent());
        UUID after = sentFile(a, chat, "b.png", "image/png", PNG);
        // Known and accepted: the link in hand works until it expires (see LINK_SECONDS). New files are out of reach at once.
        assertThat(StorageTestApi.get(madeEarlier).statusCode()).isEqualTo(200);
        getAs(c, "/api/v1/attachments/" + after).andExpect(status().isNotFound());
        // What they could see before they left stays theirs, like the messages themselves.
        getAs(c, "/api/v1/attachments/" + before).andExpect(status().isOk());
    }

    @Test
    void aNewMemberOnOpenHistoryMayOpenOldFilesButNotOnClosedHistory() throws Exception {
        User a = user(), b = user(), late = user(), lateToo = user();
        UUID open = group(a, true, b), closed = group(a, false, b);
        UUID f1 = sentFile(a, open, "a.png", "image/png", PNG), f2 = sentFile(a, closed, "a.png", "image/png", PNG);
        postAs(a, chatUrl(open) + "/members", json(Map.of("user_ids", List.of(late.id())))).andExpect(status().isOk());
        postAs(a, chatUrl(closed) + "/members", json(Map.of("user_ids", List.of(lateToo.id())))).andExpect(status().isOk());
        getAs(late, "/api/v1/attachments/" + f1).andExpect(status().isOk());
        getAs(lateToo, "/api/v1/attachments/" + f2).andExpect(status().isNotFound());
    }

    @Test
    void aSizeThatDoesNotMatchWhatWasUploadedIsRefusedAndTheFileIsDeleted() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        JsonNode up = body(startUpload(a, chat, "a.png", "image/png", 5).andExpect(status().isCreated()));
        UUID file = UUID.fromString(up.get("attachment").get("id").asString());
        String path = a.id() + "/" + file;
        storedPaths.add(path);
        assertThat(StorageTestApi.put(up.get("upload_url").asString(), "image/png", PNG).statusCode()).isEqualTo(200);
        sendFiles(a, chat, null, file).andExpect(status().isBadRequest());
        assertThat(StorageTestApi.exists(path)).isFalse();
        assertThat(LocalSupabase.count("select count(*) from public.attachments where id = ?", file)).isZero();
        assertThat(messageCount(chat)).isZero();
    }

    @Test
    void aTypeThatDoesNotMatchWhatWasUploadedIsRefused() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        // A page called image/png: Storage takes it (the type is allowed), our check of the first bytes does not.
        UUID page = upload(a, chat, "a.png", "image/png", HTML);
        sendFiles(a, chat, null, page).andExpect(status().isBadRequest());
        assertThat(StorageTestApi.exists(pathOf(page, a))).isFalse();
        // Declared PNG, sent as JPEG: the stored type is not the declared one.
        JsonNode up = body(startUpload(a, chat, "a.png", "image/png", PNG.length).andExpect(status().isCreated()));
        UUID file = UUID.fromString(up.get("attachment").get("id").asString());
        storedPaths.add(a.id() + "/" + file);
        assertThat(StorageTestApi.put(up.get("upload_url").asString(), "image/jpeg", PNG).statusCode()).isEqualTo(200);
        sendFiles(a, chat, null, file).andExpect(status().isBadRequest());
        assertThat(messageCount(chat)).isZero();
    }

    private String pathOf(UUID file, User u) {
        return u.id() + "/" + file;
    }

    @Test
    void storageItselfRefusesHtmlSvgAndOversizeThroughAValidUploadLink() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        JsonNode up = body(startUpload(a, chat, "a.png", "image/png", 10).andExpect(status().isCreated()));
        String url = up.get("upload_url").asString();
        UUID file = UUID.fromString(up.get("attachment").get("id").asString());
        storedPaths.add(a.id() + "/" + file);
        assertThat(StorageTestApi.put(url, "text/html", HTML).statusCode()).isGreaterThanOrEqualTo(400);
        assertThat(StorageTestApi.put(url, "image/svg+xml", "<svg onload=alert(1)/>".getBytes()).statusCode()).isGreaterThanOrEqualTo(400);
        assertThat(StorageTestApi.put(url, "image/png", new byte[(int) AttachmentRules.MAX_BYTES + 1]).statusCode()).isGreaterThanOrEqualTo(400);
        assertThat(StorageTestApi.exists(a.id() + "/" + file)).isFalse();
    }

    @Test
    void anUploadLinkWorksOnce() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        JsonNode up = body(startUpload(a, chat, "a.png", "image/png", PNG.length).andExpect(status().isCreated()));
        UUID file = UUID.fromString(up.get("attachment").get("id").asString());
        storedPaths.add(a.id() + "/" + file);
        String url = up.get("upload_url").asString();
        assertThat(StorageTestApi.put(url, "image/png", PNG).statusCode()).isEqualTo(200);
        assertThat(StorageTestApi.put(url, "image/png", new byte[PNG.length]).statusCode()).isGreaterThanOrEqualTo(400);
        sendFiles(a, chat, null, file).andExpect(status().isCreated());
    }

    @Test
    void anUnfinishedUploadCannotBeSentUntilItIsFinished() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        JsonNode up = body(startUpload(a, chat, "a.png", "image/png", PNG.length).andExpect(status().isCreated()));
        UUID file = UUID.fromString(up.get("attachment").get("id").asString());
        storedPaths.add(a.id() + "/" + file);
        sendFiles(a, chat, null, file).andExpect(status().isConflict());
        assertThat(LocalSupabase.count("select count(*) from public.attachments where id = ? and message_id is null", file)).isEqualTo(1);
        StorageTestApi.put(up.get("upload_url").asString(), "image/png", PNG);
        sendFiles(a, chat, null, file).andExpect(status().isCreated());
    }

    @Test
    void aThumbnailIsServedAndCheckedLikeTheFile() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        var req = Map.of("conversation_id", chat, "file_name", "a.png", "mime_type", "image/png", "size_bytes", PNG.length,
                "thumbnail", Map.of("mime_type", "image/png", "size_bytes", PNG.length));
        JsonNode up = body(postAs(a, "/api/v1/uploads", json(req)).andExpect(status().isCreated()));
        UUID file = UUID.fromString(up.get("attachment").get("id").asString());
        storedPaths.add(a.id() + "/" + file);
        storedPaths.add(a.id() + "/" + file + ".thumb");
        StorageTestApi.put(up.get("upload_url").asString(), "image/png", PNG);
        sendFiles(a, chat, null, file).andExpect(status().isConflict()); // thumbnail not there yet
        StorageTestApi.put(up.get("thumbnail_upload_url").asString(), "image/png", PNG);
        var sent = body(sendFiles(a, chat, null, file).andExpect(status().isCreated()));
        assertThat(sent.get("attachments").get(0).get("has_thumbnail").asBoolean()).isTrue();
        assertThat(StorageTestApi.get(link(b, file, "?thumbnail=true")).body()).isEqualTo(PNG);
        // A file with no thumbnail has no thumbnail link.
        UUID plain = sentFile(a, chat, "b.png", "image/png", PNG);
        getAs(b, "/api/v1/attachments/" + plain + "?thumbnail=true").andExpect(status().isNotFound());
    }

    @Test
    void aThumbnailThatIsReallyAPageIsRefused() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        var req = Map.of("conversation_id", chat, "file_name", "a.png", "mime_type", "image/png", "size_bytes", PNG.length,
                "thumbnail", Map.of("mime_type", "image/png", "size_bytes", HTML.length));
        JsonNode up = body(postAs(a, "/api/v1/uploads", json(req)).andExpect(status().isCreated()));
        UUID file = UUID.fromString(up.get("attachment").get("id").asString());
        storedPaths.add(a.id() + "/" + file);
        storedPaths.add(a.id() + "/" + file + ".thumb");
        StorageTestApi.put(up.get("upload_url").asString(), "image/png", PNG);
        StorageTestApi.put(up.get("thumbnail_upload_url").asString(), "image/png", HTML);
        sendFiles(a, chat, null, file).andExpect(status().isBadRequest());
        assertThat(StorageTestApi.exists(a.id() + "/" + file + ".thumb")).isFalse();
    }

    @Test
    void erasingTheMessageErasesTheFileAndOldLinksStopWorking() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID file = sentFile(a, chat, "a.png", "image/png", PNG);
        String path = pathOf(file);
        String oldLink = link(b, file, "");
        assertThat(StorageTestApi.get(oldLink).statusCode()).isEqualTo(200);
        deleteAs(a, "/api/v1/messages/" + messageOf(file)).andExpect(status().isNoContent());
        assertThat(StorageTestApi.exists(path)).isFalse();
        assertThat(StorageTestApi.get(oldLink).statusCode()).isGreaterThanOrEqualTo(400);
        assertThat(LocalSupabase.count("select count(*) from public.attachments where id = ?", file)).isZero();
        // The message row stays, as erased messages do.
        assertThat(messageCount(chat)).isEqualTo(1);
    }

    @Test
    void aGroupAdminErasingSomeonesMessageErasesItsFileToo() throws Exception {
        User a = user(), b = user();
        UUID chat = group(a, true, b);
        UUID file = sentFile(b, chat, "a.png", "image/png", PNG);
        String path = pathOf(file);
        deleteAs(a, "/api/v1/messages/" + messageOf(file)).andExpect(status().isNoContent());
        assertThat(StorageTestApi.exists(path)).isFalse();
    }

    @Test
    void aFileAnotherRowStillUsesStaysUntilTheLastUserIsErased() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID f1 = sentFile(a, chat, "a.png", "image/png", PNG);
        String path = pathOf(f1);
        // What a forward will do (S4-2): a second message whose row points at the same stored file.
        UUID m2 = UUID.fromString(body(send(a, chat, "forwarded").andExpect(status().isCreated())).get("id").asString());
        LocalSupabase.exec("update public.messages set kind = 'media' where id = ?", m2);
        LocalSupabase.exec("insert into public.attachments (uploaded_by, message_id, kind, path, file_name, mime_type, size_bytes) values (?, ?, 'image', ?, 'a.png', 'image/png', ?)",
                a.id(), m2, path, PNG.length);
        deleteAs(a, "/api/v1/messages/" + messageOf(f1)).andExpect(status().isNoContent());
        assertThat(StorageTestApi.exists(path)).as("still used by the forward").isTrue();
        assertThat(LocalSupabase.count("select count(*) from public.attachments where path = ?", path)).isEqualTo(1);
        deleteAs(a, "/api/v1/messages/" + m2).andExpect(status().isNoContent());
        assertThat(StorageTestApi.exists(path)).isFalse();
    }

    @Test
    void erasingOneMessageNeverTouchesAnUploadStillInProgress() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID sentFile = sentFile(a, chat, "a.png", "image/png", PNG);
        JsonNode up = body(startUpload(a, chat, "b.png", "image/png", PNG.length).andExpect(status().isCreated()));
        UUID inProgress = UUID.fromString(up.get("attachment").get("id").asString());
        storedPaths.add(a.id() + "/" + inProgress);
        deleteAs(a, "/api/v1/messages/" + messageOf(sentFile)).andExpect(status().isNoContent());
        // The upload finishes after the erase and can still be sent.
        assertThat(StorageTestApi.put(up.get("upload_url").asString(), "image/png", PNG).statusCode()).isEqualTo(200);
        sendFiles(a, chat, null, inProgress).andExpect(status().isCreated());
    }

    @Test
    void theSweepRemovesOldUnusedUploadsAndKeepsNewOnes() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID old = upload(a, chat, "a.png", "image/png", PNG), fresh = upload(a, chat, "b.png", "image/png", PNG);
        LocalSupabase.exec("update public.attachments set created_at = now() - interval '25 hours' where id = ?", old);
        String oldPath = pathOf(old), freshPath = pathOf(fresh);
        attachments.sweep();
        assertThat(StorageTestApi.exists(oldPath)).isFalse();
        assertThat(LocalSupabase.count("select count(*) from public.attachments where id = ?", old)).isZero();
        assertThat(StorageTestApi.exists(freshPath)).isTrue();
        // A swept upload cannot be sent any more.
        sendFiles(a, chat, null, old).andExpect(status().isBadRequest());
        sendFiles(a, chat, null, fresh).andExpect(status().isCreated());
    }

    @Test
    void theSweepRemovesOldFilesNoRowNamesButNotNewOnesOrOnesInUse() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        // An upload link used after its message was erased: the file exists, no row names it.
        JsonNode up = body(startUpload(a, chat, "a.png", "image/png", PNG.length).andExpect(status().isCreated()));
        UUID stray = UUID.fromString(up.get("attachment").get("id").asString());
        String strayPath = a.id() + "/" + stray;
        storedPaths.add(strayPath);
        StorageTestApi.put(up.get("upload_url").asString(), "image/png", PNG);
        LocalSupabase.exec("delete from public.attachments where id = ?", stray);
        UUID young = UUID.randomUUID();
        String youngPath = a.id() + "/" + young;
        storedPaths.add(youngPath);
        JsonNode up2 = body(startUpload(a, chat, "b.png", "image/png", PNG.length).andExpect(status().isCreated()));
        UUID young2 = UUID.fromString(up2.get("attachment").get("id").asString());
        storedPaths.add(a.id() + "/" + young2);
        StorageTestApi.put(up2.get("upload_url").asString(), "image/png", PNG);
        UUID used = sentFile(a, chat, "c.png", "image/png", PNG);
        LocalSupabase.exec("update storage.objects set created_at = now() - interval '25 hours' where bucket_id = 'attachments' and name in (?, ?)", strayPath, pathOf(used));
        attachments.sweepStrayFiles();
        assertThat(StorageTestApi.exists(strayPath)).as("old and unnamed").isFalse();
        assertThat(StorageTestApi.exists(pathOf(used))).as("old but in use").isTrue();
        assertThat(StorageTestApi.exists(a.id() + "/" + young2)).as("new").isTrue();
    }

    @Test
    void theSweepFinishesAnEraseThatFailedEarlier() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID file = sentFile(a, chat, "a.png", "image/png", PNG);
        String path = pathOf(file);
        // As if Storage had been down when the message was erased: the message is erased, the row and file remain.
        LocalSupabase.exec("update public.messages set content = null, deleted_at = now() where id = ?", messageOf(file));
        attachments.sweep();
        assertThat(StorageTestApi.exists(path)).isFalse();
        assertThat(LocalSupabase.count("select count(*) from public.attachments where id = ?", file)).isZero();
    }
}
