package com.chatapp.chat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.support.SupabaseTestUsers.User;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Import;
import org.springframework.context.event.EventListener;
import org.springframework.http.MediaType;

/** POST /conversations/{id}/typing: the server is the only sender on chat:{id}, so it decides who typed. */
@Import(TypingTests.Listener.class)
class TypingTests extends ChatTestBase {

    static final List<TypingChanged> events = new CopyOnWriteArrayList<>();

    @TestConfiguration
    static class Listener {
        @EventListener
        void on(TypingChanged e) {
            events.add(e);
        }
    }

    static String typing(UUID chat) {
        return "/api/v1/conversations/" + chat + "/typing";
    }

    List<TypingChanged> eventsFor(UUID chat) {
        return events.stream().filter(e -> e.conversationId().equals(chat)).toList();
    }

    @Test
    void aMemberTypingIsRelayedWithTheUserFromTheirTokenAndNobodyElse() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        postAs(a, typing(chat), json(Map.of("is_typing", true))).andExpect(status().isNoContent());
        assertThat(eventsFor(chat)).containsExactly(new TypingChanged(chat, a.id(), true));
        // A body can not name another user: unknown fields are ignored and the token decides.
        postAs(b, typing(chat), json(Map.of("is_typing", true, "user_id", a.id()))).andExpect(status().isNoContent());
        assertThat(eventsFor(chat)).containsExactly(new TypingChanged(chat, a.id(), true), new TypingChanged(chat, b.id(), true));
    }

    @Test
    void aStrangerGets404AndNothingIsRelayed() throws Exception {
        User a = user(), b = user(), stranger = user();
        UUID chat = startChat(a, b);
        postAs(stranger, typing(chat), json(Map.of("is_typing", true))).andExpect(status().isNotFound());
        postAs(stranger, typing(UUID.randomUUID()), json(Map.of("is_typing", true))).andExpect(status().isNotFound());
        assertThat(eventsFor(chat)).isEmpty();
    }

    @Test
    void someoneWhoLeftGets403AndNothingIsRelayed() throws Exception {
        User a = user(), b = user(), c = user();
        var r = postAs(a, "/api/v1/conversations", json(Map.of("type", "group", "name", "G", "user_ids", List.of(b.id(), c.id()))));
        UUID chat = UUID.fromString(body(r.andExpect(status().isCreated())).get("id").asString());
        postAs(b, typing(chat), json(Map.of("is_typing", true))).andExpect(status().isNoContent());
        deleteAs(b, "/api/v1/conversations/" + chat + "/members/" + b.id()).andExpect(status().isNoContent());
        events.clear();
        postAs(b, typing(chat), json(Map.of("is_typing", true))).andExpect(status().isForbidden());
        assertThat(eventsFor(chat)).isEmpty();
    }

    @Test
    void noLoginIs401AndABadBodyIs400() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        mvc.perform(post(typing(chat)).contentType(MediaType.APPLICATION_JSON).content("{\"is_typing\":true}")).andExpect(status().isUnauthorized());
        postAs(a, typing(chat), "{}").andExpect(status().isBadRequest());
        postAs(a, typing(chat), json(Map.of("is_typing", "yes"))).andExpect(status().isBadRequest());
        assertThat(eventsFor(chat)).isEmpty();
    }

    @Test
    void repeatsWithinASecondAreAnsweredButNotRelayedAndAChangeOfStateAlwaysIs() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        for (int i = 0; i < 5; i++) {
            postAs(a, typing(chat), json(Map.of("is_typing", true))).andExpect(status().isNoContent());
        }
        assertThat(eventsFor(chat)).hasSize(1);
        postAs(a, typing(chat), json(Map.of("is_typing", false))).andExpect(status().isNoContent());
        assertThat(eventsFor(chat)).extracting(TypingChanged::typing).containsExactly(true, false);
        // Another chat of the same person is counted on its own.
        UUID other = startChat(a, user());
        postAs(a, typing(other), json(Map.of("is_typing", true))).andExpect(status().isNoContent());
        assertThat(eventsFor(other)).hasSize(1);
    }

    @Test
    void afterTheThrottleWindowATypingEventIsRelayedAgain() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        postAs(a, typing(chat), json(Map.of("is_typing", true))).andExpect(status().isNoContent());
        Thread.sleep(TypingService.MIN_GAP_MS + 100);
        postAs(a, typing(chat), json(Map.of("is_typing", true))).andExpect(status().isNoContent());
        assertThat(eventsFor(chat)).hasSize(2);
    }

    @Test
    void aChatOverTheMemberCapIsAnsweredButNeverRelayed() throws Exception {
        User a = user();
        var ids = new java.util.ArrayList<UUID>();
        for (int i = 0; i < TypingService.MAX_MEMBERS; i++) ids.add(user().id());
        var r = postAs(a, "/api/v1/conversations", json(Map.of("type", "group", "name", "Big", "user_ids", ids)));
        UUID big = UUID.fromString(body(r.andExpect(status().isCreated())).get("id").asString());
        postAs(a, typing(big), json(Map.of("is_typing", true))).andExpect(status().isNoContent());
        assertThat(eventsFor(big)).isEmpty();
        // Control: the same call in a chat at the cap (50 members) is relayed.
        UUID ok = UUID.fromString(body(postAs(a, "/api/v1/conversations", json(Map.of("type", "group", "name", "Ok", "user_ids", ids.subList(1, ids.size())))).andExpect(status().isCreated())).get("id").asString());
        postAs(a, typing(ok), json(Map.of("is_typing", true))).andExpect(status().isNoContent());
        assertThat(eventsFor(ok)).hasSize(1);
    }
}
