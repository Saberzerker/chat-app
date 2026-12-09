package com.chatapp.chat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.support.LocalSupabase;
import com.chatapp.support.Sandboxes;
import com.chatapp.support.SupabaseTestUsers.User;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;
import tools.jackson.databind.JsonNode;

/**
 * P-6, delete chat. 1-1: hides the chat and its history for the caller only, until a newer message. Group: exit and delete.
 * Repo room: an admin deletes it for everyone after typing the repo's full name. Needs the local Supabase.
 */
class DeleteChatTests extends ChatTestBase {

    static final String CHATS = "/api/v1/conversations";

    @AfterAll
    static void sandboxes() {
        Sandboxes.deleteAll();
    }

    // ---- helpers ----

    ResultActions deleteRoom(User u, UUID room, String fullName) throws Exception {
        return mvc.perform(delete("/api/v1/rooms/" + room).header("Authorization", "Bearer " + u.token())
                .contentType(MediaType.APPLICATION_JSON).content(json(Map.of("repo_full_name", fullName))));
    }

    UUID group(User admin, User... others) throws Exception {
        List<UUID> ids = new ArrayList<>();
        for (User o : others) ids.add(o.id());
        var r = postAs(admin, CHATS, json(Map.of("type", "group", "name", "g", "user_ids", ids, "history_open", true)));
        return UUID.fromString(body(r.andExpect(status().isCreated())).get("id").asString());
    }

    /** A repo room without GitHub: a group turned into one, as RepoRoomService would have made it. */
    UUID room(User admin, User... others) throws Exception {
        UUID chat = group(admin, others);
        LocalSupabase.exec("update public.conversations set type = 'repo', name = 'acme/widgets' where id = ?", chat);
        LocalSupabase.exec("insert into public.repo_rooms (conversation_id, repo_owner, repo_name) values (?, 'acme', 'widgets')", chat);
        return chat;
    }

    UUID sent(User u, UUID chat, String text) throws Exception {
        return UUID.fromString(body(send(u, chat, text).andExpect(status().isCreated())).get("id").asString());
    }

    List<String> texts(User u, UUID chat, String query) throws Exception {
        List<String> out = new ArrayList<>();
        body(getAs(u, CHATS + "/" + chat + "/messages" + query).andExpect(status().isOk())).get("messages").forEach(m -> out.add(m.get("content").asString()));
        return out;
    }

    JsonNode listed(User u, UUID chat) throws Exception {
        for (JsonNode row : body(getAs(u, CHATS).andExpect(status().isOk()))) {
            if (row.get("id").asString().equals(chat.toString())) {
                return row;
            }
        }
        return null;
    }

    int hits(User u, UUID chat, String q) throws Exception {
        return body(postAs(u, CHATS + "/" + chat + "/search", json(Map.of("query", q))).andExpect(status().isOk())).get("results").size();
    }

    // ---- 1-1 ----

    @Test
    void anOutsiderCannotDeleteSomeoneElsesChat() throws Exception {
        User a = user(), b = user(), x = user();
        UUID chat = startChat(a, b);
        sent(a, chat, "hello");
        deleteAs(x, CHATS + "/" + chat).andExpect(status().isNotFound());
        assertThat(texts(a, chat, "")).containsExactly("hello");
        assertThat(texts(b, chat, "")).containsExactly("hello");
    }

    @Test
    void deletingHidesTheChatAndItsHistoryForMeOnly() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID first = sent(a, chat, "secretword one");
        sent(b, chat, "secretword two");

        deleteAs(a, CHATS + "/" + chat).andExpect(status().isNoContent());
        deleteAs(a, CHATS + "/" + chat).andExpect(status().isNoContent()); // twice is harmless

        assertThat(listed(a, chat)).isNull();
        assertThat(texts(a, chat, "")).isEmpty();
        assertThat(texts(a, chat, "?after=0")).isEmpty();
        assertThat(texts(a, chat, "?around=1")).isEmpty();
        assertThat(hits(a, chat, "secretword")).isZero();
        getAs(a, "/api/v1/messages/" + first + "/thread").andExpect(status().isNotFound());
        postAs(a, "/api/v1/messages/" + first + "/forward", json(Map.of("destinations", List.of(Map.of("user_id", b.id(), "client_id", UUID.randomUUID())))))
                .andExpect(status().isNotFound());

        // The other person still has everything.
        assertThat(texts(b, chat, "")).containsExactly("secretword one", "secretword two");
        assertThat(listed(b, chat).get("last_message").get("content").asString()).isEqualTo("secretword two");
        assertThat(hits(b, chat, "secretword")).isEqualTo(2);
    }

    @Test
    void aNewMessageBringsTheChatBackWithOnlyTheNewMessage() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID old = sent(a, chat, "old one");
        sent(b, chat, "old two");
        deleteAs(a, CHATS + "/" + chat).andExpect(status().isNoContent());

        var reply = postAs(b, CHATS + "/" + chat + "/messages", json(Map.of("client_id", UUID.randomUUID(), "content", "new one", "reply_to_id", old)));
        reply.andExpect(status().isCreated());

        JsonNode row = listed(a, chat);
        assertThat(row).isNotNull();
        assertThat(row.get("last_message").get("content").asString()).isEqualTo("new one");
        assertThat(row.get("unread_count").asInt()).isEqualTo(1);
        JsonNode page = body(getAs(a, CHATS + "/" + chat + "/messages").andExpect(status().isOk())).get("messages");
        assertThat(page).hasSize(1);
        assertThat(page.get(0).get("content").asString()).isEqualTo("new one");
        assertThat(page.get(0).get("reply_to").isNull()).isTrue(); // the quoted message is gone for a
        assertThat(texts(b, chat, "")).containsExactly("old one", "old two", "new one");
    }

    // ---- group ----

    @Test
    void exitAndDeleteLeavesTheGroupAndHidesItForMe() throws Exception {
        User a = user(), b = user(), c = user();
        UUID chat = group(a, b, c);
        sent(b, chat, "before");

        deleteAs(a, CHATS + "/" + chat).andExpect(status().isNoContent());

        assertThat(listed(a, chat)).isNull();
        assertThat(texts(a, chat, "")).isEmpty();
        assertThat(LocalSupabase.count("select count(*) from public.conversation_members where conversation_id = ? and user_id = ? and left_at_seq is not null", chat, a.id())).isEqualTo(1);
        // Leave rules ran: a "left" message, and the longest-standing member took over as admin.
        List<String> seenByB = new ArrayList<>();
        body(getAs(b, CHATS + "/" + chat + "/messages")).get("messages").forEach(m -> seenByB.add(m.get("content").asString()));
        assertThat(seenByB).anyMatch(t -> t.contains("\"event\":\"left\"")).anyMatch(t -> t.contains("\"event\":\"made_admin\""));
        assertThat(LocalSupabase.count("select count(*) from public.conversation_members where conversation_id = ? and role = 'admin' and left_at_seq is null", chat)).isEqualTo(1);

        sent(b, chat, "after"); // a left: nothing brings it back
        assertThat(listed(a, chat)).isNull();
        assertThat(texts(a, chat, "")).isEmpty();
        sendRefused(a, chat);
    }

    void sendRefused(User u, UUID chat) throws Exception {
        send(u, chat, "x").andExpect(status().isForbidden());
    }

    @Test
    void beingAddedBackShowsTheGroupAgainWithoutTheDeletedHistory() throws Exception {
        User a = user(), b = user();
        UUID chat = group(a, b);
        sent(a, chat, "before");
        deleteAs(b, CHATS + "/" + chat).andExpect(status().isNoContent());
        postAs(a, CHATS + "/" + chat + "/members", json(Map.of("user_ids", List.of(b.id())))).andExpect(status().isOk());

        assertThat(listed(b, chat)).isNotNull();
        assertThat(texts(b, chat, "")).noneMatch(t -> t.equals("before"));
    }

    // ---- repo room ----

    @Test
    void anAdminDeletesTheRoomForEveryoneWithTheRightName() throws Exception {
        User admin = user(), m = user();
        UUID room = room(admin, m);
        sent(m, room, "hi");

        deleteRoom(admin, room, "acme/widget").andExpect(status().isBadRequest());
        deleteRoom(admin, room, "ACME/WIDGETS").andExpect(status().isBadRequest());
        assertThat(LocalSupabase.count("select count(*) from public.conversations where id = ?", room)).isEqualTo(1);

        deleteRoom(admin, room, "acme/widgets").andExpect(status().isNoContent());
        assertThat(LocalSupabase.count("select count(*) from public.conversations where id = ?", room)).isZero();
        assertThat(listed(m, room)).isNull();
        getAs(m, CHATS + "/" + room).andExpect(status().isNotFound());
        deleteRoom(admin, room, "acme/widgets").andExpect(status().isNotFound());
    }

    @Test
    void onlyAnAdminMayDeleteARoom() throws Exception {
        User admin = user(), m = user(), x = user();
        UUID room = room(admin, m);
        deleteRoom(m, room, "acme/widgets").andExpect(status().isForbidden());
        deleteRoom(x, room, "acme/widgets").andExpect(status().isNotFound());
        UUID plainGroup = group(admin, m);
        deleteRoom(admin, plainGroup, "g").andExpect(status().isNotFound()); // /rooms is for repo rooms only
        assertThat(LocalSupabase.count("select count(*) from public.conversations where id in (?, ?)", room, plainGroup)).isEqualTo(2);
    }

    // ---- demo sandbox wall ----

    @Test
    void aDemoAccountCannotDeleteAcrossTheWall() throws Exception {
        User r1 = user(), r2 = user(), d = user();
        Sandboxes.join(Sandboxes.create(), d.id());
        UUID chat = startChat(r1, r2);
        sent(r1, chat, "real");
        UUID room = room(r1, r2);
        deleteAs(d, CHATS + "/" + chat).andExpect(status().isNotFound());
        deleteRoom(d, room, "acme/widgets").andExpect(status().isNotFound());
        assertThat(texts(r2, chat, "")).containsExactly("real");
        assertThat(LocalSupabase.count("select count(*) from public.conversations where id = ?", room)).isEqualTo(1);
    }
}
