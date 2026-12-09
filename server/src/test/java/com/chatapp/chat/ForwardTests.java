package com.chatapp.chat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.support.LocalSupabase;
import com.chatapp.support.SupabaseTestUsers.User;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.Import;
import org.springframework.test.web.servlet.ResultActions;
import tools.jackson.databind.JsonNode;

/** A10b: forwards. */
@Import(EventSpy.class)
class ForwardTests extends AttachmentTestBase {

    static Map<String, Object> to(UUID chat) {
        return new HashMap<>(Map.of("conversation_id", chat, "client_id", UUID.randomUUID()));
    }

    static Map<String, Object> toUser(User u) {
        return new HashMap<>(Map.of("user_id", u.id(), "client_id", UUID.randomUUID()));
    }

    @SafeVarargs
    final ResultActions forward(User u, UUID message, Map<String, Object>... dest) throws Exception {
        return postAs(u, "/api/v1/messages/" + message + "/forward", json(Map.of("destinations", List.of(dest))));
    }

    UUID msg(User u, UUID chat, String text) throws Exception {
        return UUID.fromString(body(send(u, chat, text).andExpect(status().isCreated())).get("id").asString());
    }

    JsonNode first(ResultActions r, int code) throws Exception {
        return body(r.andExpect(status().is(code))).get("messages").get(0);
    }

    JsonNode feed(User u, UUID chat) throws Exception {
        return body(getAs(u, chatUrl(chat) + "/messages").andExpect(status().isOk())).get("messages");
    }

    @Test
    void aTextIsCopiedWithItsOriginalSenderAndChat() throws Exception {
        User a = user(), b = user(), c = user();
        UUID source = group(a, true, b), dest = startChat(b, c);
        UUID original = msg(a, source, "hello there");
        JsonNode m = first(forward(b, original, to(dest)), 201);
        assertThat(m.get("content").asString()).isEqualTo("hello there");
        assertThat(m.get("sender_id").asString()).isEqualTo(b.id().toString());
        assertThat(m.get("conversation_id").asString()).isEqualTo(dest.toString());
        assertThat(m.get("kind").asString()).isEqualTo("text");
        assertThat(m.get("forwarded_from_user_id").asString()).isEqualTo(a.id().toString());
        assertThat(m.get("forwarded_from_conversation_id").asString()).isEqualTo(source.toString());
        assertThat(m.get("forwarded_from").get("conversation_name").asString()).isEqualTo("G");
        assertThat(m.get("forwarded_from").get("display_name").isNull()).isFalse();
        assertThat(m.get("reply_to_id").isNull()).isTrue();
        assertThat(m.get("thread_root_id").isNull()).isTrue();
        assertThat(m.get("seq").asLong()).isEqualTo(1);
        JsonNode seen = feed(c, dest).get(0);
        assertThat(seen.get("forwarded_from_user_id").asString()).isEqualTo(a.id().toString());
        assertThat(seen.get("forwarded_from").get("conversation_name").asString()).isEqualTo("G");
    }

    @Test
    void forwardingYourOwnMessageIsStillLabelled() throws Exception {
        User a = user(), b = user(), c = user();
        UUID source = startChat(a, b), dest = startChat(a, c);
        JsonNode m = first(forward(a, msg(a, source, "mine"), to(dest)), 201);
        assertThat(m.get("forwarded_from_user_id").asString()).isEqualTo(a.id().toString());
    }

    @Test
    void aForwardOfAForwardKeepsTheFirstSender() throws Exception {
        User a = user(), b = user(), c = user(), d = user();
        UUID s1 = startChat(a, b), s2 = startChat(b, c), s3 = startChat(c, d);
        UUID copy = UUID.fromString(first(forward(b, msg(a, s1, "x"), to(s2)), 201).get("id").asString());
        JsonNode second = first(forward(c, copy, to(s3)), 201);
        assertThat(second.get("forwarded_from_user_id").asString()).isEqualTo(a.id().toString());
        assertThat(second.get("forwarded_from_conversation_id").asString()).isEqualTo(s1.toString());
    }

    @Test
    void onlyThatMessageIsForwardedFromAThread() throws Exception {
        User a = user(), b = user(), c = user();
        UUID chat = startChat(a, b), dest = startChat(a, c);
        UUID root = msg(a, chat, "A");
        UUID r1 = UUID.fromString(body(postAs(b, chatUrl(chat) + "/messages", json(Map.of("client_id", UUID.randomUUID(), "content", "B", "reply_to_id", root)))).get("id").asString());
        UUID r2 = UUID.fromString(body(postAs(a, chatUrl(chat) + "/messages", json(Map.of("client_id", UUID.randomUUID(), "content", "C", "reply_to_id", r1)))).get("id").asString());
        JsonNode m = first(forward(a, r2, to(dest)), 201);
        assertThat(m.get("content").asString()).isEqualTo("C");
        assertThat(m.get("reply_to_id").isNull()).isTrue();
        assertThat(m.get("thread_root_id").isNull()).isTrue();
        assertThat(messageCount(dest)).isEqualTo(1);
    }

    @Test
    void anErasedMessageCannotBeForwarded() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b), dest = startChat(a, user());
        UUID m = msg(a, chat, "oops");
        deleteAs(a, "/api/v1/messages/" + m).andExpect(status().isNoContent());
        forward(b, m, to(dest)).andExpect(status().isGone());
        assertThat(messageCount(dest)).isZero();
    }

    @Test
    void youCanOnlyForwardWhatYouCanSee() throws Exception {
        User a = user(), b = user(), c = user(), stranger = user();
        UUID chat = group(a, false, b), dest = startChat(stranger, c);
        UUID old = msg(a, chat, "before c");
        forward(stranger, old, to(dest)).andExpect(status().isNotFound());
        postAs(a, chatUrl(chat) + "/members", json(Map.of("user_ids", List.of(c.id())))).andExpect(status().isOk());
        UUID cDest = startChat(c, stranger);
        forward(c, old, to(cDest)).andExpect(status().isNotFound());
        forward(c, UUID.randomUUID(), to(cDest)).andExpect(status().isNotFound());
        assertThat(messageCount(dest) + messageCount(cDest)).isZero();
    }

    @Test
    void someoneWhoLeftCannotForwardFromTheChatAnymore() throws Exception {
        User a = user(), b = user(), c = user();
        UUID chat = group(a, true, b, c), dest = startChat(c, user());
        UUID m = msg(a, chat, "kept");
        deleteAs(c, chatUrl(chat) + "/members/" + c.id()).andExpect(status().isNoContent());
        UUID later = msg(a, chat, "after they left");
        forward(c, m, to(dest)).andExpect(status().isForbidden()); // even what they saw before
        forward(c, later, to(dest)).andExpect(status().isNotFound());
        assertThat(messageCount(dest)).isZero();
    }

    @Test
    void oneToFiveDestinationsNoDuplicates() throws Exception {
        User a = user();
        UUID source = startChat(a, user());
        UUID m = msg(a, source, "spread");
        List<Map<String, Object>> six = new ArrayList<>();
        for (int i = 0; i < 6; i++) {
            six.add(to(startChat(a, user())));
        }
        forward(a, m, six.toArray(new Map[0])).andExpect(status().isBadRequest());
        postAs(a, "/api/v1/messages/" + m + "/forward", json(Map.of("destinations", List.of()))).andExpect(status().isBadRequest());
        Map<String, Object> one = six.get(0);
        forward(a, m, one, new HashMap<>(Map.of("conversation_id", one.get("conversation_id"), "client_id", UUID.randomUUID()))).andExpect(status().isBadRequest());
        forward(a, m, one, new HashMap<>(Map.of("conversation_id", six.get(1).get("conversation_id"), "client_id", one.get("client_id")))).andExpect(status().isBadRequest());
        forward(a, m, new HashMap<>(Map.of("client_id", UUID.randomUUID()))).andExpect(status().isBadRequest());
        forward(a, m, new HashMap<>(Map.of("client_id", UUID.randomUUID(), "user_id", a.id(), "conversation_id", source))).andExpect(status().isBadRequest());
        forward(a, m, new HashMap<>(Map.of("conversation_id", source))).andExpect(status().isBadRequest());
        for (Map<String, Object> d : six) {
            assertThat(messageCount((UUID) d.get("conversation_id"))).isZero();
        }
        JsonNode five = body(forward(a, m, six.subList(0, 5).toArray(new Map[0])).andExpect(status().isCreated()));
        assertThat(five.get("messages")).hasSize(5);
        assertThat(five.get("messages").get(3).get("conversation_id").asString()).isEqualTo(six.get(3).get("conversation_id").toString());
    }

    @Test
    void aBadDestinationStopsEverything() throws Exception {
        User a = user(), b = user(), stranger = user(), c = user();
        UUID source = startChat(a, b), good = startChat(a, c), notMine = startChat(stranger, user());
        UUID m = msg(a, source, "x");
        forward(a, m, to(good), to(notMine)).andExpect(status().isNotFound());
        forward(a, m, to(good), to(UUID.randomUUID())).andExpect(status().isNotFound());
        UUID g = group(a, true, c);
        deleteAs(a, chatUrl(g) + "/members/" + a.id()).andExpect(status().isNoContent());
        forward(a, m, to(good), to(g)).andExpect(status().isForbidden());
        assertThat(messageCount(good)).isZero();
    }

    @Test
    void aPersonIsReachedOnlyThroughASharedChat() throws Exception {
        User a = user(), b = user(), c = user(), loner = user();
        UUID source = startChat(a, b);
        UUID shared = group(a, true, c);
        UUID m = msg(a, source, "hi c");
        forward(a, m, toUser(loner)).andExpect(status().isForbidden());
        forward(a, m, toUser(a)).andExpect(status().isBadRequest());
        JsonNode r = first(forward(a, m, toUser(c)), 201);
        UUID direct = UUID.fromString(r.get("conversation_id").asString());
        assertThat(direct).isNotEqualTo(shared);
        assertThat(LocalSupabase.count("select count(*) from public.conversations where id = ? and type = 'direct'", direct)).isEqualTo(1);
        // The 1-1 exists now and is reused.
        assertThat(first(forward(a, m, toUser(c)), 201).get("conversation_id").asString()).isEqualTo(direct.toString());
        assertThat(messageCount(direct)).isEqualTo(2);
    }

    @Test
    void someoneYouOnlyMetInAChatYouLeftIsNotAConnection() throws Exception {
        User a = user(), b = user(), c = user();
        UUID source = startChat(a, b);
        UUID shared = group(a, true, c);
        UUID m = msg(a, source, "x");
        deleteAs(a, chatUrl(shared) + "/members/" + a.id()).andExpect(status().isNoContent());
        forward(a, m, toUser(c)).andExpect(status().isForbidden());
    }

    @Test
    void repeatingTheRequestMakesNoDuplicates() throws Exception {
        User a = user();
        UUID source = startChat(a, user()), d1 = startChat(a, user()), d2 = startChat(a, user());
        UUID m = msg(a, source, "once");
        Map<String, Object> x = to(d1), y = to(d2);
        first(forward(a, m, x, y), 201);
        assertThat(body(forward(a, m, x, y).andExpect(status().isOk())).get("messages")).hasSize(2);
        assertThat(messageCount(d1)).isEqualTo(1);
        assertThat(messageCount(d2)).isEqualTo(1);
        // A half-done request (only x saved) finishes: x untouched, the new one made.
        UUID d3 = startChat(a, user());
        Map<String, Object> z = to(d3);
        first(forward(a, m, x, z), 201);
        assertThat(messageCount(d1)).isEqualTo(1);
        assertThat(messageCount(d3)).isEqualTo(1);
        // The same client_id into another chat is refused.
        forward(a, m, new HashMap<>(Map.of("conversation_id", d3, "client_id", x.get("client_id")))).andExpect(status().isConflict());
    }

    @Test
    void eachNewCopyIsAnnouncedOnceAndARepeatIsNot() throws Exception {
        User a = user();
        UUID dest = startChat(a, user());
        UUID m = msg(a, startChat(a, user()), "n");
        Map<String, Object> x = to(dest);
        forward(a, m, x).andExpect(status().isCreated());
        forward(a, m, x).andExpect(status().isOk());
        assertThat(EventSpy.seen.stream().filter(e -> e.message().conversationId().equals(dest)).toList()).hasSize(1);
        assertThat(EventSpy.seen.stream().filter(e -> e.message().conversationId().equals(dest)).findFirst().orElseThrow().message().forwardedFromUserId()).isEqualTo(a.id());
    }

    @Test
    void aForwardInTheSameChatWorksAndSecretChatsAreOut() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID m = msg(a, chat, "again");
        assertThat(first(forward(b, m, to(chat)), 201).get("seq").asLong()).isEqualTo(2);
        UUID secret = UUID.randomUUID();
        LocalSupabase.exec("insert into public.conversations (id, type, created_by) values (?, 'secret', ?)", secret, a.id());
        LocalSupabase.exec("insert into public.conversation_members (conversation_id, user_id) values (?, ?)", secret, a.id());
        forward(a, m, to(secret)).andExpect(status().isBadRequest());
        UUID inSecret = UUID.randomUUID();
        LocalSupabase.exec("insert into public.messages (id, conversation_id, sender_id, seq, client_id, ciphertext) values (?, ?, ?, 1, gen_random_uuid(), 'zzz')", inSecret, secret, a.id());
        forward(a, inSecret, to(chat)).andExpect(status().isBadRequest());
    }

    @Test
    void systemMessagesCannotBeForwarded() throws Exception {
        User a = user(), b = user();
        UUID g = group(a, true, b), dest = startChat(a, user());
        UUID sys = UUID.fromString(feed(a, g).get(0).get("id").asString());
        forward(a, sys, to(dest)).andExpect(status().isBadRequest());
    }

    @Test
    void filesAreLinkedNotReUploadedAndSurviveTheOriginalsErase() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b), dest = startChat(b, user());
        UUID file = messageWithFile(a, chat);
        UUID original = UUID.fromString(feed(a, chat).get(0).get("id").asString());
        JsonNode m = first(forward(b, original, to(dest)), 201);
        assertThat(m.get("kind").asString()).isEqualTo("media");
        assertThat(m.get("attachments")).hasSize(1);
        UUID copy = UUID.fromString(m.get("attachments").get(0).get("id").asString());
        assertThat(copy).isNotEqualTo(file);
        assertThat(LocalSupabase.count("select count(distinct path) from public.attachments where id in (?, ?)", file, copy)).isEqualTo(1);
        deleteAs(a, "/api/v1/messages/" + original).andExpect(status().isNoContent());
        assertThat(LocalSupabase.count("select count(*) from public.attachments where id = ?", copy)).isEqualTo(1);
        assertThat(LocalSupabase.count("select count(*) from public.attachments where id = ?", file)).isZero();
        assertThat(feed(b, dest).get(0).get("attachments")).hasSize(1);
    }

    @Test
    void erasingTheOriginalOrLeavingDoesNotTouchTheCopy() throws Exception {
        User a = user(), b = user(), c = user();
        UUID chat = group(a, true, b), dest = startChat(b, c);
        UUID m = msg(a, chat, "stays");
        first(forward(b, m, to(dest)), 201);
        deleteAs(a, "/api/v1/messages/" + m).andExpect(status().isNoContent());
        deleteAs(b, chatUrl(chat) + "/members/" + b.id()).andExpect(status().isNoContent());
        JsonNode copy = feed(c, dest).get(0);
        assertThat(copy.get("content").asString()).isEqualTo("stays");
        assertThat(copy.get("deleted_at").isNull()).isTrue();
    }

    @Test
    void forwardingNeedsALogin() throws Exception {
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/v1/messages/" + UUID.randomUUID() + "/forward")
                .contentType("application/json").content("{}")).andExpect(status().isUnauthorized());
    }
}
