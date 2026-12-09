package com.chatapp.chat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.hotcache.HotStore;
import com.chatapp.support.LocalSupabase;
import com.chatapp.support.SupabaseTestUsers.User;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.TestPropertySource;
import tools.jackson.databind.JsonNode;

/**
 * S4-5: the Redis copy of a chat's newest messages. A fake store stands in for Redis. Never stale after an edit, erase, new message or
 * removal; access always checked; chat works when the store is down, empty-handed or full of garbage.
 */
@Import(HotCacheTests.Fake.class)
@TestPropertySource(properties = "app.redis.pause-ms=300")
class HotCacheTests extends ChatTestBase {

    static class FakeStore implements HotStore {
        final Map<String, String> data = new ConcurrentHashMap<>();
        final AtomicInteger gets = new AtomicInteger(), puts = new AtomicInteger();
        volatile boolean down;

        public Optional<String> get(String key) {
            gets.incrementAndGet();
            if (down) throw new IllegalStateException("redis down");
            return Optional.ofNullable(data.get(key));
        }

        public void put(String key, String value, int ttl) {
            if (down) throw new IllegalStateException("redis down");
            puts.incrementAndGet();
            data.put(key, value);
        }

        public void delete(String key) {
            if (down) throw new IllegalStateException("redis down");
            data.remove(key);
        }
    }

    @TestConfiguration
    static class Fake {
        @Bean
        FakeStore fakeStore() {
            return new FakeStore();
        }
    }

    @Autowired
    FakeStore store;

    @BeforeEach
    void reset() {
        store.data.clear();
        store.gets.set(0);
        store.puts.set(0);
        store.down = false;
    }

    String url(UUID chat) {
        return "/api/v1/conversations/" + chat + "/messages";
    }

    List<String> open(User u, UUID chat) throws Exception {
        List<String> out = new ArrayList<>();
        for (JsonNode m : body(getAs(u, url(chat)).andExpect(status().isOk())).get("messages")) {
            out.add(m.get("content").isNull() ? null : m.get("content").asString());
        }
        return out;
    }

    UUID group(User admin, boolean historyOpen, User... others) throws Exception {
        List<UUID> ids = new ArrayList<>();
        for (User o : others) ids.add(o.id());
        return UUID.fromString(body(postAs(admin, "/api/v1/conversations", json(Map.of("type", "group", "name", "G", "user_ids", ids, "history_open", historyOpen)))
                .andExpect(status().isCreated())).get("id").asString());
    }

    @Test
    void theSecondOpenComesFromTheCopy() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        send(a, chat, "one").andExpect(status().isCreated());
        assertThat(open(b, chat)).containsExactly("one");
        assertThat(store.puts.get()).isEqualTo(1);
        // Changed behind the server's back, so only the copy still says "one": proof the copy is what was served.
        LocalSupabase.exec("update public.messages set content = 'TAMPERED' where conversation_id = ?::uuid", chat);
        assertThat(open(a, chat)).containsExactly("one");
        assertThat(store.puts.get()).isEqualTo(1);
    }

    @Test
    void newMessagesEditsAndErasesShowAtOnce() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID m1 = UUID.fromString(body(send(a, chat, "one").andExpect(status().isCreated())).get("id").asString());
        assertThat(open(b, chat)).containsExactly("one");
        send(b, chat, "two").andExpect(status().isCreated());
        assertThat(open(a, chat)).containsExactly("one", "two");
        patchAs(a, "/api/v1/messages/" + m1, json(Map.of("content", "one edited"))).andExpect(status().isOk());
        assertThat(open(b, chat)).containsExactly("one edited", "two");
        deleteAs(a, "/api/v1/messages/" + m1).andExpect(status().isNoContent());
        assertThat(open(b, chat)).containsExactly("two");
        assertThat(open(a, chat)).containsExactly("two");
    }

    @Test
    void aStaleCopyIsNeverServedEvenIfTheDeleteWasMissed() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID m1 = UUID.fromString(body(send(a, chat, "one").andExpect(status().isCreated())).get("id").asString());
        open(b, chat);
        String key = store.data.keySet().iterator().next();
        String old = store.data.get(key);
        deleteAs(a, "/api/v1/messages/" + m1).andExpect(status().isNoContent());
        store.data.put(key, old); // Redis "missed" the removal and still holds the old copy
        assertThat(open(b, chat)).isEmpty();
    }

    @Test
    void removedAndLateMembersOnlySeeTheirOwnWindowFromAWarmCopy() throws Exception {
        User a = user(), b = user(), late = user();
        UUID chat = group(a, false, b); // closed history
        send(a, chat, "early").andExpect(status().isCreated());
        open(a, chat); // warm
        postAs(a, "/api/v1/conversations/" + chat + "/members", json(Map.of("user_ids", List.of(late.id())))).andExpect(status().isOk());
        send(a, chat, "later").andExpect(status().isCreated());
        open(a, chat); // warm with everything
        assertThat(open(late, chat)).contains("later").doesNotContain("early");
        // b leaves; what is sent afterwards is not b's, whatever the copy holds.
        deleteAs(b, "/api/v1/conversations/" + chat + "/members/" + b.id()).andExpect(status().isNoContent());
        send(a, chat, "after b left").andExpect(status().isCreated());
        open(a, chat);
        assertThat(open(b, chat)).contains("early", "later").doesNotContain("after b left");
    }

    @Test
    void aWindowThatHidesMostOfTheCopyStillGetsAFullCorrectPage() throws Exception {
        User a = user(), late = user();
        UUID chat = group(a, false);
        seed(chat, a, 60);
        open(a, chat);
        postAs(a, "/api/v1/conversations/" + chat + "/members", json(Map.of("user_ids", List.of(late.id())))).andExpect(status().isOk());
        for (int i = 0; i < 3; i++) send(a, chat, "new " + i).andExpect(status().isCreated());
        List<String> seen = open(late, chat);
        assertThat(seen).hasSize(4).contains("new 0", "new 2"); // the add message plus the three
        assertThat(seen).noneMatch(s -> s != null && s.startsWith("m"));
    }

    @Test
    void anOutsiderIsRefusedEvenWhenTheCopyIsWarm() throws Exception {
        User a = user(), b = user(), out = user();
        UUID chat = startChat(a, b);
        send(a, chat, "private").andExpect(status().isCreated());
        open(b, chat);
        assertThat(store.data).isNotEmpty();
        getAs(out, url(chat)).andExpect(status().isNotFound());
    }

    @Test
    void chatWorksWhileTheStoreIsDownAndComesBack() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        send(a, chat, "one").andExpect(status().isCreated());
        store.down = true;
        assertThat(open(b, chat)).containsExactly("one");
        send(b, chat, "two").andExpect(status().isCreated());
        patchAs(b, "/api/v1/messages/" + body(getAs(b, url(chat))).get("messages").get(1).get("id").asString(), json(Map.of("content", "two!"))).andExpect(status().isOk());
        int getsWhileDown = store.gets.get();
        assertThat(open(a, chat)).containsExactly("one", "two!");
        assertThat(store.gets.get()).isEqualTo(getsWhileDown); // paused: not asked again
        store.down = false;
        Thread.sleep(400);
        assertThat(open(a, chat)).containsExactly("one", "two!");
        assertThat(store.puts.get()).isPositive();
    }

    @Test
    void aBrokenEntryIsIgnored() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        send(a, chat, "one").andExpect(status().isCreated());
        store.data.put("chat:" + chat + ":latest", "{not json");
        assertThat(open(b, chat)).containsExactly("one");
        store.data.put("chat:" + chat + ":latest", "{\"last_seq\":1,\"change_seq\":0,\"rows\":[{\"bad\":1}]}");
        assertThat(open(b, chat)).containsExactly("one");
    }

    @Test
    void pagesBeyondTheNewestAreNeverCached() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        seed(chat, a, 120);
        getAs(b, url(chat) + "?before=60").andExpect(status().isOk());
        getAs(b, url(chat) + "?after=10").andExpect(status().isOk());
        assertThat(store.gets.get()).isZero();
        JsonNode newest = body(getAs(b, url(chat)).andExpect(status().isOk()));
        assertThat(newest.get("messages")).hasSize(50);
        assertThat(newest.get("has_more").asBoolean()).isTrue();
        assertThat(newest.get("messages").get(49).get("seq").asLong()).isEqualTo(120);
    }
}
