package com.chatapp.chat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.support.LocalSupabase;
import com.chatapp.support.SupabaseTestUsers.User;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

class ConversationTests extends ChatTestBase {

    @Test
    void sameChatFromEitherSide() throws Exception {
        User a = user(), b = user();
        var first = postAs(a, "/api/v1/conversations", json(Map.of("type", "direct", "user_id", b.id())));
        first.andExpect(status().isCreated());
        UUID id = UUID.fromString(body(first).get("id").asString());
        var fromB = postAs(b, "/api/v1/conversations", json(Map.of("type", "direct", "user_id", a.id())));
        fromB.andExpect(status().isOk());
        assertThat(body(fromB).get("id").asString()).isEqualTo(id.toString());
        postAs(a, "/api/v1/conversations", json(Map.of("type", "direct", "user_id", b.id()))).andExpect(status().isOk());
        assertThat(LocalSupabase.count("select count(*) from public.conversation_members where conversation_id = ?", id)).isEqualTo(2);
    }

    @Test
    void bothStartingAtOnceGetOneChat() throws Exception {
        var pool = Executors.newFixedThreadPool(8);
        try {
            for (int round = 0; round < 5; round++) {
                User a = user(), b = user();
                List<Callable<String>> calls = new ArrayList<>();
                for (int i = 0; i < 4; i++) {
                    calls.add(() -> body(postAs(a, "/api/v1/conversations", json(Map.of("type", "direct", "user_id", b.id())))).get("id").asString());
                    calls.add(() -> body(postAs(b, "/api/v1/conversations", json(Map.of("type", "direct", "user_id", a.id())))).get("id").asString());
                }
                Set<String> ids = new TreeSet<>();
                for (Future<String> f : pool.invokeAll(calls)) {
                    ids.add(f.get());
                }
                assertThat(ids).hasSize(1);
                assertThat(LocalSupabase.count("select count(*) from public.conversations where direct_key like ?", "%" + a.id() + "%")).isEqualTo(1);
            }
        } finally {
            pool.shutdown();
        }
    }

    @Test
    void refusesSelfUnknownUserAndOtherTypes() throws Exception {
        User a = user(), b = user();
        postAs(a, "/api/v1/conversations", json(Map.of("type", "direct", "user_id", a.id()))).andExpect(status().isBadRequest());
        postAs(a, "/api/v1/conversations", json(Map.of("type", "direct", "user_id", UUID.randomUUID()))).andExpect(status().isNotFound());
        postAs(a, "/api/v1/conversations", json(Map.of("type", "group", "user_id", b.id()))).andExpect(status().isBadRequest());
        postAs(a, "/api/v1/conversations", "{\"type\":\"direct\"}").andExpect(status().isBadRequest());
        postAs(a, "/api/v1/conversations", "{\"type\":\"direct\",\"user_id\":\"nope\"}").andExpect(status().isBadRequest());
    }

    @Test
    void userWhoNeverCalledMeDoesNotCauseA500() throws Exception {
        User fresh = users.create("{}");
        getAs(fresh, "/api/v1/conversations").andExpect(status().isOk());
        getAs(fresh, "/api/v1/conversations/" + UUID.randomUUID()).andExpect(status().isNotFound());
        getAs(fresh, "/api/v1/conversations/" + UUID.randomUUID() + "/messages").andExpect(status().isNotFound());
        send(fresh, UUID.randomUUID(), "hi").andExpect(status().isNotFound());
        User other = user();
        // Starting a chat is the one call that needs a profile; it makes one.
        postAs(fresh, "/api/v1/conversations", json(Map.of("type", "direct", "user_id", other.id()))).andExpect(status().isCreated());
        User fresh2 = users.create("{}");
        postAs(other, "/api/v1/conversations", json(Map.of("type", "direct", "user_id", fresh2.id()))).andExpect(status().isNotFound());
    }

    @Test
    void usernameClashWhileMakingTheCallersProfileDoesNotBreakStartingAChat() throws Exception {
        // GitHub name already taken by someone else: making the profile hits a unique clash inside the transaction.
        String taken = "clash-" + UUID.randomUUID().toString().substring(0, 8);
        users.createProfileOnly(taken, "Holder");
        User fresh = users.create("{}");
        com.chatapp.support.SupabaseTestUsers.addGithubIdentity(fresh.id(), taken, "Fresh");
        User other = user();
        var r = postAs(fresh, "/api/v1/conversations", json(Map.of("type", "direct", "user_id", other.id())));
        r.andExpect(status().isCreated());
        assertThat(LocalSupabase.count("select count(*) from public.profiles where id = ?", fresh.id())).isEqualTo(1);
    }

    @Test
    void outsiderGetsTheSameAnswerAsForAChatThatDoesNotExist() throws Exception {
        User a = user(), b = user(), outsider = user();
        UUID chat = startChat(a, b);
        send(a, chat, "secret").andExpect(status().isCreated());
        for (String suffix : new String[] {"", "/messages", "/messages?before=5", "/messages?after=0"}) {
            var real = getAs(outsider, "/api/v1/conversations/" + chat + suffix).andReturn().getResponse();
            var fake = getAs(outsider, "/api/v1/conversations/" + UUID.randomUUID() + suffix).andReturn().getResponse();
            assertThat(real.getStatus()).isEqualTo(404).isEqualTo(fake.getStatus());
            assertThat(real.getContentAsString()).isEqualTo(fake.getContentAsString());
        }
        var real = send(outsider, chat, "hi").andReturn().getResponse();
        var fake = send(outsider, UUID.randomUUID(), "hi").andReturn().getResponse();
        assertThat(real.getStatus()).isEqualTo(404).isEqualTo(fake.getStatus());
        assertThat(real.getContentAsString()).isEqualTo(fake.getContentAsString());
        assertThat(messageCount(chat)).isEqualTo(1);
        assertThat(body(getAs(outsider, "/api/v1/conversations"))).isEmpty();
    }

    @Test
    void detailShowsOnlyPublicProfileFields() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        LocalSupabase.exec("update public.profiles set bio = 'private bio', dnd_message = 'x', github_username = 'gh' where id = ?", b.id());
        JsonNode detail = body(getAs(a, "/api/v1/conversations/" + chat).andExpect(status().isOk()));
        assertThat(detail.get("type").asString()).isEqualTo("direct");
        assertThat(detail.get("members")).hasSize(2);
        for (JsonNode m : detail.get("members")) {
            assertThat(m.propertyNames()).containsExactlyInAnyOrder("id", "username", "display_name", "avatar_path", "github_username", "role", "delivered_seq", "read_seq", "joined_at");
        }
        JsonNode list = body(getAs(a, "/api/v1/conversations")).get(0);
        assertThat(list.get("other_user").propertyNames()).containsExactlyInAnyOrder("id", "username", "display_name", "avatar_path", "github_username", "demo");
        assertThat(list.get("other_user").get("demo").asBoolean()).isFalse();
        assertThat(list.get("other_user").get("id").asString()).isEqualTo(b.id().toString());
    }

    @Test
    void listIsNewestFirstWithLastMessageAndUnreadCountAndOwnMessagesAreNotUnread() throws Exception {
        User me = user(), x = user(), y = user(), z = user();
        UUID cx = startChat(me, x), cy = startChat(y, me), cz = startChat(me, z);
        send(x, cx, "from x 1").andExpect(status().isCreated());
        send(x, cx, "from x 2").andExpect(status().isCreated());
        send(me, cy, "mine").andExpect(status().isCreated());
        send(y, cy, "from y").andExpect(status().isCreated());
        send(me, cx, "my reply").andExpect(status().isCreated()); // newest overall
        JsonNode list = body(getAs(me, "/api/v1/conversations").andExpect(status().isOk()));
        assertThat(list).hasSize(3);
        assertThat(list.get(0).get("id").asString()).isEqualTo(cx.toString());
        assertThat(list.get(1).get("id").asString()).isEqualTo(cy.toString());
        assertThat(list.get(2).get("id").asString()).isEqualTo(cz.toString());
        assertThat(list.get(0).get("last_message").get("content").asString()).isEqualTo("my reply");
        assertThat(list.get(0).get("last_message").get("seq").asLong()).isEqualTo(3);
        assertThat(list.get(0).get("unread_count").asInt()).isEqualTo(2); // x's two; my reply is not unread
        assertThat(list.get(1).get("unread_count").asInt()).isEqualTo(1); // y's; "mine" is not
        assertThat(list.get(2).get("last_message").isNull()).isTrue();
        assertThat(list.get(2).get("unread_count").asInt()).isZero();
        assertThat(list.get(0).get("other_user").get("id").asString()).isEqualTo(x.id().toString());
        JsonNode xs = body(getAs(x, "/api/v1/conversations")).get(0);
        assertThat(xs.get("unread_count").asInt()).isEqualTo(1); // only "my reply"
        LocalSupabase.exec("update public.conversation_members set read_seq = 2 where conversation_id = ? and user_id = ?", cx, me.id());
        assertThat(body(getAs(me, "/api/v1/conversations")).get(0).get("unread_count").asInt()).isZero();
    }

    @Test
    void listHonoursHistoryFromAndLeftAt() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        seed(chat, a, 6);
        LocalSupabase.exec("update public.conversation_members set history_from_seq = 3, left_at_seq = 5 where conversation_id = ? and user_id = ?", chat, b.id());
        JsonNode item = body(getAs(b, "/api/v1/conversations")).get(0);
        assertThat(item.get("last_message").get("seq").asLong()).isEqualTo(5);
        assertThat(item.get("unread_count").asInt()).isEqualTo(3); // seq 3, 4, 5
        assertThat(body(getAs(a, "/api/v1/conversations")).get(0).get("last_message").get("seq").asLong()).isEqualTo(6);
    }
}
