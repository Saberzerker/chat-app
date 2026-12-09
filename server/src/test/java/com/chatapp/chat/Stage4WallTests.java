package com.chatapp.chat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.support.LocalSupabase;
import com.chatapp.support.Sandboxes;
import com.chatapp.support.SupabaseTestUsers.User;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.ResultActions;

/**
 * The sandbox wall on the stage 4 calls that reach people. A chat can never hold people from both sides, so each test first
 * makes that impossible-by-the-API situation straight in the database (as a leak or old data would), then checks the call still
 * refuses to cross: forwarding to a person, and @mentions.
 */
class Stage4WallTests extends ChatTestBase {

    @AfterAll
    static void remove() {
        users.deleteAll();
        Sandboxes.deleteAll();
    }

    User inSandbox(UUID sandbox) throws Exception {
        User u = user();
        Sandboxes.join(sandbox, u.id());
        return u;
    }

    UUID directBetween(User a, User b) {
        UUID id = UUID.randomUUID();
        String key = a.id().toString().compareTo(b.id().toString()) < 0 ? a.id() + ":" + b.id() : b.id() + ":" + a.id();
        LocalSupabase.exec("insert into public.conversations (id, type, direct_key, created_by) values (?, 'direct', ?, ?)", id, key, a.id());
        LocalSupabase.exec("insert into public.conversation_members (conversation_id, user_id) values (?, ?), (?, ?)", id, a.id(), id, b.id());
        return id;
    }

    ResultActions forwardToUser(User from, UUID message, User to) throws Exception {
        return postAs(from, "/api/v1/messages/" + message + "/forward", json(Map.of("destinations", List.of(Map.of("user_id", to.id(), "client_id", UUID.randomUUID())))));
    }

    UUID say(User u, UUID chat, String text) throws Exception {
        return UUID.fromString(body(send(u, chat, text).andExpect(status().isCreated())).get("id").asString());
    }

    @Test
    void forwardingToAPersonAcrossTheWallIsRefusedEvenWithAnOldDirectChat() throws Exception {
        UUID s = Sandboxes.create();
        User demo = inSandbox(s), real = user(), friend = user();
        UUID source = startChat(real, friend);
        UUID old = directBetween(demo, real); // a direct chat that should never exist
        UUID m = say(real, source, "hello");
        forwardToUser(real, m, demo).andExpect(status().isNotFound());
        UUID mine = say(demo, old, "from the demo side");
        forwardToUser(demo, mine, real).andExpect(status().isNotFound());
        assertThat(messageCount(old)).isEqualTo(1);
    }

    @Test
    void forwardingToAPersonMetOnlyInASharedChatAcrossTheWallIsRefused() throws Exception {
        UUID s = Sandboxes.create();
        User demo = inSandbox(s), real = user(), friend = user();
        UUID mixed = startChat(real, friend);
        LocalSupabase.exec("insert into public.conversation_members (conversation_id, user_id) values (?, ?)", mixed, demo.id());
        UUID m = say(real, mixed, "hello");
        forwardToUser(real, m, demo).andExpect(status().isNotFound());
        forwardToUser(demo, m, real).andExpect(status().isNotFound());
    }

    @Test
    void forwardingToAPersonOnTheSameSideStillWorks() throws Exception {
        UUID s = Sandboxes.create();
        User a = inSandbox(s), b = inSandbox(s), c = inSandbox(s);
        UUID source = startChat(a, b);
        UUID dest = startChat(a, c);
        UUID m = say(a, source, "hello");
        forwardToUser(a, m, c).andExpect(status().is2xxSuccessful());
        assertThat(messageCount(dest)).isEqualTo(1);
        User r1 = user(), r2 = user();
        UUID rs = startChat(r1, r2), rd = startChat(r1, user());
        forwardToUser(r1, say(r1, rs, "real"), user()).andExpect(status().isForbidden()); // not met: the old rule, not the wall
        assertThat(rd).isNotNull();
    }

    @Test
    void aMentionNeverReachesSomeoneAcrossTheWall() throws Exception {
        UUID s = Sandboxes.create();
        User demo = inSandbox(s), real = user(), friend = user();
        UUID mixed = startChat(real, friend);
        LocalSupabase.exec("insert into public.conversation_members (conversation_id, user_id) values (?, ?)", mixed, demo.id());
        String demoName = LocalSupabase.query("select username from public.profiles where id = ?::uuid", demo.id());
        String friendName = LocalSupabase.query("select username from public.profiles where id = ?::uuid", friend.id());
        UUID m = say(real, mixed, "@" + demoName + " and @" + friendName);
        assertThat(LocalSupabase.query("select string_agg(user_id::text, ',') from public.message_mentions where message_id = ?::uuid", m)).isEqualTo(friend.id().toString());
    }

    @Test
    void aMentionOnTheSameSideStillCounts() throws Exception {
        UUID s = Sandboxes.create();
        User a = inSandbox(s), b = inSandbox(s);
        UUID chat = startChat(a, b);
        String bName = LocalSupabase.query("select username from public.profiles where id = ?::uuid", b.id());
        UUID m = say(a, chat, "@" + bName);
        assertThat(LocalSupabase.query("select string_agg(user_id::text, ',') from public.message_mentions where message_id = ?::uuid", m)).isEqualTo(b.id().toString());
    }
}
