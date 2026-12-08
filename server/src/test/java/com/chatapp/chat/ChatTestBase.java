package com.chatapp.chat;

import static com.chatapp.support.LocalSupabase.API_URL;
import static com.chatapp.support.LocalSupabase.DB_PASSWORD;
import static com.chatapp.support.LocalSupabase.DB_URL;
import static com.chatapp.support.LocalSupabase.DB_USER;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.support.LocalSupabase;
import com.chatapp.support.SupabaseTestUsers;
import com.chatapp.support.SupabaseTestUsers.User;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import tools.jackson.databind.JsonNode;

/** Shared helpers for the chat tests. Needs the local Supabase running. */
@SpringBootTest
@AutoConfigureMockMvc
abstract class ChatTestBase {

    static final SupabaseTestUsers users = new SupabaseTestUsers();

    @Autowired
    MockMvc mvc;

    @DynamicPropertySource
    static void props(DynamicPropertyRegistry r) {
        r.add("app.supabase-url", () -> API_URL);
        r.add("spring.datasource.url", () -> DB_URL);
        r.add("spring.datasource.username", () -> DB_USER);
        r.add("spring.datasource.password", () -> DB_PASSWORD);
    }

    @AfterAll
    static void cleanUp() {
        users.deleteAll();
    }

    /** A logged-in user who has already called GET /me. */
    User user() throws Exception {
        User u = users.create("{}");
        getAs(u, "/api/v1/me").andExpect(status().isOk());
        return u;
    }

    ResultActions getAs(User u, String path) throws Exception {
        return mvc.perform(get(path).header("Authorization", "Bearer " + u.token()));
    }

    ResultActions postAs(User u, String path, String json) throws Exception {
        return mvc.perform(post(path).header("Authorization", "Bearer " + u.token())
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    ResultActions patchAs(User u, String path, String json) throws Exception {
        return mvc.perform(patch(path).header("Authorization", "Bearer " + u.token())
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    ResultActions deleteAs(User u, String path) throws Exception {
        return mvc.perform(delete(path).header("Authorization", "Bearer " + u.token()));
    }

    static String json(Object o) {
        return LocalSupabase.JSON.writeValueAsString(o);
    }

    static JsonNode body(ResultActions r) throws Exception {
        return LocalSupabase.JSON.readTree(r.andReturn().getResponse().getContentAsString());
    }

    UUID startChat(User a, User b) throws Exception {
        ResultActions r = postAs(a, "/api/v1/conversations", json(Map.of("type", "direct", "user_id", b.id())));
        return UUID.fromString(body(r.andExpect(status().is2xxSuccessful())).get("id").asString());
    }

    ResultActions send(User u, UUID chat, UUID clientId, String text) throws Exception {
        return postAs(u, "/api/v1/conversations/" + chat + "/messages", json(Map.of("client_id", clientId, "content", text)));
    }

    ResultActions send(User u, UUID chat, String text) throws Exception {
        return send(u, chat, UUID.randomUUID(), text);
    }

    /** Inserts n text messages straight into the table (seq continues from last_seq) and fixes last_seq. */
    static void seed(UUID chat, User sender, int n) {
        LocalSupabase.exec("""
                insert into public.messages (conversation_id, sender_id, seq, client_id, content)
                select ?, ?, c.last_seq + g, gen_random_uuid(), 'm' || (c.last_seq + g)
                from public.conversations c, generate_series(1, ?) g where c.id = ?""", chat, sender.id(), n, chat);
        LocalSupabase.exec("update public.conversations set last_seq = last_seq + ?, last_message_at = now() where id = ?", n, chat);
    }

    static long lastSeq(UUID chat) {
        return LocalSupabase.count("select last_seq from public.conversations where id = ?", chat);
    }

    static long messageCount(UUID chat) {
        return LocalSupabase.count("select count(*) from public.messages where conversation_id = ?", chat);
    }
}
