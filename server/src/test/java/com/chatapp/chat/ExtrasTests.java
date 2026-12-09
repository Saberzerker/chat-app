package com.chatapp.chat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.folder.Organized;
import com.chatapp.support.LocalSupabase;
import com.chatapp.support.StorageTestApi;
import com.chatapp.support.SupabaseTestUsers.User;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Import;
import org.springframework.context.event.EventListener;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.ResultActions;
import tools.jackson.databind.JsonNode;

/** S4-13: mute (private to the member), do-not-disturb hours on the profile, group description and photo (admin only). */
@Import(ExtrasTests.Listener.class)
class ExtrasTests extends AttachmentTestBase {

    static final List<Organized> events = new CopyOnWriteArrayList<>();

    @TestConfiguration
    static class Listener {
        @EventListener
        void on(Organized e) {
            events.add(e);
        }
    }

    /** Group photos use the real local Storage. */
    @DynamicPropertySource
    static void realSupabase(DynamicPropertyRegistry r) {
        r.add("app.supabase-url", () -> LocalSupabase.API_URL);
        r.add("app.supabase-secret-key", () -> LocalSupabase.SECRET_KEY);
    }

    ResultActions putAs(User u, String path, String json) throws Exception {
        var b = put(path).header("Authorization", "Bearer " + u.token());
        return mvc.perform(json == null ? b : b.contentType(MediaType.APPLICATION_JSON).content(json));
    }

    JsonNode listRow(User u, UUID chat) throws Exception {
        for (JsonNode c : body(getAs(u, "/api/v1/conversations").andExpect(status().isOk()))) {
            if (c.get("id").asString().equals(chat.toString())) return c;
        }
        throw new AssertionError("chat not in list");
    }

    // ---- mute ----

    @Test
    void muteIsPrivateToTheMember() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        send(a, chat, "hi").andExpect(status().isCreated());
        putAs(b, "/api/v1/conversations/" + chat + "/mute", null).andExpect(status().isNoContent());
        assertThat(listRow(b, chat).get("muted").asBoolean()).isTrue();
        assertThat(listRow(b, chat).get("muted_until").isNull()).isTrue(); // until unmuted
        assertThat(body(getAs(b, chatUrl(chat))).get("muted").asBoolean()).isTrue();
        assertThat(listRow(a, chat).get("muted").asBoolean()).isFalse();
        assertThat(body(getAs(a, chatUrl(chat))).get("muted").asBoolean()).isFalse();
    }

    @Test
    void muteUntilATimeThenUnmute() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        Instant until = Instant.now().plusSeconds(3600).truncatedTo(java.time.temporal.ChronoUnit.SECONDS);
        putAs(a, "/api/v1/conversations/" + chat + "/mute", json(Map.of("until", until.toString()))).andExpect(status().isNoContent());
        JsonNode row = listRow(a, chat);
        assertThat(row.get("muted").asBoolean()).isTrue();
        assertThat(Instant.parse(row.get("muted_until").asString())).isEqualTo(until);
        deleteAs(a, "/api/v1/conversations/" + chat + "/mute").andExpect(status().isNoContent());
        assertThat(listRow(a, chat).get("muted").asBoolean()).isFalse();
        // An end time that has passed is not a mute.
        LocalSupabase.exec("update public.conversation_members set muted_until = now() - interval '1 minute' where conversation_id = ? and user_id = ?", chat, a.id());
        assertThat(listRow(a, chat).get("muted").asBoolean()).isFalse();
    }

    @Test
    void muteRefusesOutsidersAndBadTimes() throws Exception {
        User a = user(), b = user(), c = user();
        UUID chat = startChat(a, b);
        putAs(c, "/api/v1/conversations/" + chat + "/mute", null).andExpect(status().isNotFound());
        deleteAs(c, "/api/v1/conversations/" + chat + "/mute").andExpect(status().isNotFound());
        putAs(a, "/api/v1/conversations/" + chat + "/mute", json(Map.of("until", Instant.now().minusSeconds(60).toString()))).andExpect(status().isBadRequest());
        putAs(a, "/api/v1/conversations/" + chat + "/mute", json(Map.of("until", "tomorrow"))).andExpect(status().isBadRequest());
        assertThat(LocalSupabase.count("select count(*) from public.conversation_members where conversation_id = ? and muted_until is not null", chat)).isZero();
    }

    @Test
    void muteAnnouncesToOwnDevicesOnlyAndOnlyWhenItChanged() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        events.clear();
        putAs(a, "/api/v1/conversations/" + chat + "/mute", null).andExpect(status().isNoContent());
        putAs(a, "/api/v1/conversations/" + chat + "/mute", null).andExpect(status().isNoContent());
        deleteAs(a, "/api/v1/conversations/" + chat + "/mute").andExpect(status().isNoContent());
        deleteAs(a, "/api/v1/conversations/" + chat + "/mute").andExpect(status().isNoContent());
        assertThat(events).hasSize(2).allSatisfy(e -> {
            assertThat(e.userId()).isEqualTo(a.id());
            assertThat(e.event()).isEqualTo("mute.updated");
        });
    }

    // ---- do not disturb hours ----

    @Test
    void dndHoursAreSavedAndCleared() throws Exception {
        User a = user();
        JsonNode me = body(patchAs(a, "/api/v1/me", json(Map.of("dnd", true, "dnd_from", "22:00", "dnd_until", "07:30", "dnd_timezone", "Europe/Paris", "dnd_allow_mentions", false))).andExpect(status().isOk()));
        assertThat(me.get("dnd_from").asString()).isEqualTo("22:00");
        assertThat(me.get("dnd_until").asString()).isEqualTo("07:30");
        assertThat(me.get("dnd_timezone").asString()).isEqualTo("Europe/Paris");
        assertThat(me.get("dnd_allow_mentions").asBoolean()).isFalse();
        me = body(patchAs(a, "/api/v1/me", json(Map.of("dnd_from", "", "dnd_until", ""))).andExpect(status().isOk()));
        assertThat(me.get("dnd_from").isNull()).isTrue();
        assertThat(me.get("dnd_until").isNull()).isTrue();
        assertThat(me.get("dnd").asBoolean()).isTrue(); // the switch stays
    }

    @Test
    void dndHoursMustBeAPairOfRealDifferentTimesInARealZone() throws Exception {
        User a = user();
        for (Map<String, Object> bad : List.<Map<String, Object>>of(Map.of("dnd_from", "22:00"), Map.of("dnd_until", "07:00"), Map.of("dnd_from", "22:00", "dnd_until", ""),
                Map.of("dnd_from", "07:00", "dnd_until", "07:00"), Map.of("dnd_from", "24:00", "dnd_until", "07:00"), Map.of("dnd_from", "7:00", "dnd_until", "8:00"),
                Map.of("dnd_timezone", "Mars/Olympus"))) {
            patchAs(a, "/api/v1/me", json(bad)).andExpect(status().isBadRequest());
        }
        assertThat(body(getAs(a, "/api/v1/me")).get("dnd_from").isNull()).isTrue();
    }

    // ---- group description and photo ----

    @Test
    void onlyAnAdminChangesTheDescription() throws Exception {
        User a = user(), b = user(), out = user();
        UUID chat = group(a, true, b);
        patchAs(a, chatUrl(chat), json(Map.of("description", "Saturday build day"))).andExpect(status().isOk());
        assertThat(body(getAs(b, chatUrl(chat))).get("description").asString()).isEqualTo("Saturday build day");
        patchAs(b, chatUrl(chat), json(Map.of("description", "mine now"))).andExpect(status().isForbidden());
        patchAs(out, chatUrl(chat), json(Map.of("description", "x"))).andExpect(status().isNotFound());
        patchAs(a, chatUrl(chat), json(Map.of("description", "x".repeat(201)))).andExpect(status().isBadRequest());
        assertThat(body(getAs(a, chatUrl(chat))).get("description").asString()).isEqualTo("Saturday build day");
        patchAs(a, chatUrl(chat), json(Map.of("description", ""))).andExpect(status().isOk());
        assertThat(body(getAs(b, chatUrl(chat))).get("description").isNull()).isTrue();
    }

    @Test
    void descriptionCanBeSetAtCreationAndLeaversDoNotSeeIt() throws Exception {
        User a = user(), b = user();
        UUID chat = UUID.fromString(body(postAs(a, "/api/v1/conversations", json(Map.of("type", "group", "name", "G", "user_ids", List.of(b.id()), "description", "hello")))
                .andExpect(status().isCreated())).get("id").asString());
        assertThat(body(getAs(b, chatUrl(chat))).get("description").asString()).isEqualTo("hello");
        deleteAs(b, chatUrl(chat) + "/members/" + b.id()).andExpect(status().isNoContent());
        assertThat(body(getAs(b, chatUrl(chat))).get("description").isNull()).isTrue();
        postAs(a, "/api/v1/conversations", json(Map.of("type", "group", "name", "G", "user_ids", List.of(), "description", "y".repeat(201)))).andExpect(status().isBadRequest());
    }

    UUID uploadPhoto(User u, String mime, byte[] content) throws Exception {
        JsonNode up = body(postAs(u, "/api/v1/group-photos", json(Map.of("mime_type", mime, "size_bytes", content.length))).andExpect(status().isCreated()));
        UUID id = UUID.fromString(up.get("photo_id").asString());
        storedPaths.add(u.id() + "/" + id);
        assertThat(StorageTestApi.put(up.get("upload_url").asString(), mime, content).statusCode()).isEqualTo(200);
        return id;
    }

    @Test
    void aGroupPhotoGoesFromUploadToAdminToMembersOnly() throws Exception {
        User a = user(), b = user(), out = user();
        UUID chat = group(a, true, b);
        assertThat(body(getAs(a, chatUrl(chat))).get("has_photo").asBoolean()).isFalse();
        getAs(a, chatUrl(chat) + "/photo").andExpect(status().isNotFound());
        UUID photo = uploadPhoto(a, "image/png", PNG);
        patchAs(b, chatUrl(chat), json(Map.of("photo_id", uploadPhoto(b, "image/png", PNG)))).andExpect(status().isForbidden()); // not an admin
        patchAs(a, chatUrl(chat), json(Map.of("photo_id", photo))).andExpect(status().isOk());
        assertThat(body(getAs(b, chatUrl(chat))).get("has_photo").asBoolean()).isTrue();
        assertThat(listRow(b, chat).get("has_photo").asBoolean()).isTrue();
        String url = body(getAs(b, chatUrl(chat) + "/photo").andExpect(status().isOk())).get("url").asString();
        assertThat(StorageTestApi.get(url).body()).isEqualTo(PNG);
        getAs(out, chatUrl(chat) + "/photo").andExpect(status().isNotFound());
        // The same file cannot serve a second group.
        UUID other = group(a, true, b);
        patchAs(a, chatUrl(other), json(Map.of("photo_id", photo))).andExpect(status().isBadRequest());
        // Replace, then remove; the old file is gone.
        UUID photo2 = uploadPhoto(a, "image/png", PNG);
        patchAs(a, chatUrl(chat), json(Map.of("photo_id", photo2))).andExpect(status().isOk());
        assertThat(StorageTestApi.get(url).statusCode()).isNotEqualTo(200);
        patchAs(a, chatUrl(chat), json(Map.of("remove_photo", true))).andExpect(status().isOk());
        assertThat(body(getAs(a, chatUrl(chat))).get("has_photo").asBoolean()).isFalse();
        getAs(a, chatUrl(chat) + "/photo").andExpect(status().isNotFound());
    }

    @Test
    void aPhotoThatIsNotAnImageOrNotUploadedIsRefused() throws Exception {
        User a = user(), b = user();
        UUID chat = group(a, true, b);
        postAs(a, "/api/v1/group-photos", json(Map.of("mime_type", "application/pdf", "size_bytes", 10))).andExpect(status().isBadRequest());
        postAs(a, "/api/v1/group-photos", json(Map.of("mime_type", "image/png", "size_bytes", 3L * 1024 * 1024))).andExpect(status().isPayloadTooLarge());
        UUID lie = uploadPhoto(a, "image/png", HTML); // says png, is a page
        patchAs(a, chatUrl(chat), json(Map.of("photo_id", lie))).andExpect(status().isBadRequest());
        patchAs(a, chatUrl(chat), json(Map.of("photo_id", UUID.randomUUID()))).andExpect(status().isConflict());
        patchAs(a, chatUrl(chat), json(Map.of("photo_id", lie, "remove_photo", true))).andExpect(status().isBadRequest());
        assertThat(LocalSupabase.count("select count(*) from public.conversations where id = ? and avatar_path is not null", chat)).isZero();
    }

    @Test
    void aPhotoCannotBeBorrowedFromSomeoneElse() throws Exception {
        User a = user(), b = user();
        UUID mine = group(b, true, a);
        UUID photo = uploadPhoto(a, "image/png", PNG);
        // b names a's photo id: the path is built from b's id, so it is not found.
        patchAs(b, chatUrl(mine), json(Map.of("photo_id", photo))).andExpect(status().isConflict());
    }
}
