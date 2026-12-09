package com.chatapp.chat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.support.LocalSupabase;
import com.chatapp.support.SupabaseTestUsers.User;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.Import;
import org.springframework.test.web.servlet.ResultActions;
import tools.jackson.databind.JsonNode;

/** A10: replies and threads. Depth is never stored; thread_root_id = the parent's root, or the parent itself. */
@Import(EventSpy.class)
class ReplyTests extends AttachmentTestBase {

    ResultActions reply(User u, UUID chat, UUID parent, String text) throws Exception {
        Map<String, Object> m = new HashMap<>(Map.of("client_id", UUID.randomUUID(), "content", text));
        m.put("reply_to_id", parent);
        return postAs(u, chatUrl(chat) + "/messages", json(m));
    }

    UUID id(ResultActions r) throws Exception {
        return UUID.fromString(body(r.andExpect(status().isCreated())).get("id").asString());
    }

    UUID msg(User u, UUID chat, String text) throws Exception {
        return id(send(u, chat, text));
    }

    JsonNode feed(User u, UUID chat) throws Exception {
        return body(getAs(u, chatUrl(chat) + "/messages").andExpect(status().isOk())).get("messages");
    }

    @Test
    void aReplyQuotesItsParentAndStartsAThread() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID parent = msg(a, chat, "original");
        JsonNode r = body(reply(b, chat, parent, "answer").andExpect(status().isCreated()));
        assertThat(r.get("reply_to_id").asString()).isEqualTo(parent.toString());
        assertThat(r.get("thread_root_id").asString()).isEqualTo(parent.toString());
        assertThat(r.get("reply_to").get("content").asString()).isEqualTo("original");
        assertThat(r.get("reply_to").get("sender_id").asString()).isEqualTo(a.id().toString());
        assertThat(r.get("reply_to").get("deleted").asBoolean()).isFalse();
        assertThat(body(send(a, chat, "plain").andExpect(status().isCreated())).get("reply_to_id").isNull()).isTrue();
    }

    @Test
    void aReplyToAReplyStaysInTheSameThreadAtAnyDepth() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID root = msg(a, chat, "A");
        UUID prev = root;
        for (int i = 0; i < 4; i++) {
            JsonNode r = body(reply(i % 2 == 0 ? b : a, chat, prev, "n" + i).andExpect(status().isCreated()));
            assertThat(r.get("thread_root_id").asString()).isEqualTo(root.toString());
            assertThat(r.get("reply_to_id").asString()).isEqualTo(prev.toString());
            prev = UUID.fromString(r.get("id").asString());
        }
    }

    @Test
    void aParentFromAnotherChatOrThatDoesNotExistIsRefused() throws Exception {
        User a = user(), b = user(), c = user();
        UUID chat = startChat(a, b), other = startChat(a, c);
        UUID foreign = msg(a, other, "elsewhere");
        reply(a, chat, foreign, "x").andExpect(status().isBadRequest());
        reply(a, chat, UUID.randomUUID(), "x").andExpect(status().isBadRequest());
        assertThat(messageCount(chat)).isZero();
        assertThat(lastSeq(chat)).isZero();
    }

    @Test
    void aSystemMessageCannotBeQuoted() throws Exception {
        User a = user(), b = user();
        UUID chat = group(a, true, b);
        UUID sys = UUID.fromString(feed(a, chat).get(0).get("id").asString());
        reply(a, chat, sys, "x").andExpect(status().isBadRequest());
    }

    @Test
    void strangersAndLeaversCannotReply() throws Exception {
        User a = user(), b = user(), c = user(), stranger = user();
        UUID chat = group(a, true, b, c);
        UUID parent = msg(a, chat, "hi");
        reply(stranger, chat, parent, "x").andExpect(status().isNotFound());
        deleteAs(c, chatUrl(chat) + "/members/" + c.id()).andExpect(status().isNoContent());
        reply(c, chat, parent, "x").andExpect(status().isForbidden());
    }

    @Test
    void aReplyToAnErasedParentIsAllowedAndTheQuoteSaysDeleted() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID parent = msg(a, chat, "secret words");
        deleteAs(a, "/api/v1/messages/" + parent).andExpect(status().isNoContent());
        JsonNode r = body(reply(b, chat, parent, "still here").andExpect(status().isCreated()));
        assertThat(r.get("reply_to").get("deleted").asBoolean()).isTrue();
        assertThat(r.get("reply_to").get("content").isNull()).isTrue();
        JsonNode page = feed(b, chat);
        assertThat(page).hasSize(1);
        assertThat(page.get(0).get("reply_to").get("deleted").asBoolean()).isTrue();
        assertThat(page.toString()).doesNotContain("secret words");
    }

    @Test
    void aReplyToAnErasedReplyKeepsTheChain() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID root = msg(a, chat, "A");
        UUID mid = id(reply(b, chat, root, "B"));
        deleteAs(b, "/api/v1/messages/" + mid).andExpect(status().isNoContent());
        JsonNode r = body(reply(a, chat, mid, "C").andExpect(status().isCreated()));
        assertThat(r.get("thread_root_id").asString()).isEqualTo(root.toString());
        assertThat(r.get("reply_to").get("deleted").asBoolean()).isTrue();
    }

    @Test
    void aLongQuoteIsCutAndAMediaQuoteShowsItsFile() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID longParent = msg(a, chat, "x".repeat(500));
        assertThat(body(reply(b, chat, longParent, "r").andExpect(status().isCreated())).get("reply_to").get("content").asString()).hasSize(200);
        UUID file = messageWithFile(a, chat);
        UUID media = UUID.fromString(feed(a, chat).get(feed(a, chat).size() - 1).get("id").asString());
        JsonNode q = body(reply(b, chat, media, "nice").andExpect(status().isCreated())).get("reply_to");
        assertThat(q.get("kind").asString()).isEqualTo("media");
        assertThat(q.get("attachment").get("id").asString()).isEqualTo(file.toString());
        assertThat(q.get("attachment").get("kind").asString()).isEqualTo("image");
    }

    @Test
    void aMemberWhoCannotSeeTheParentGetsTheReplyWithoutAQuote() throws Exception {
        User a = user(), b = user(), c = user();
        UUID chat = group(a, false, b);
        UUID parent = msg(a, chat, "old news");
        postAs(a, chatUrl(chat) + "/members", json(Map.of("user_ids", List.of(c.id())))).andExpect(status().isOk());
        reply(b, chat, parent, "later").andExpect(status().isCreated());
        JsonNode seen = feed(c, chat);
        JsonNode last = seen.get(seen.size() - 1);
        assertThat(last.get("content").asString()).isEqualTo("later");
        assertThat(last.get("reply_to_id").asString()).isEqualTo(parent.toString());
        assertThat(last.get("reply_to").isNull()).isTrue();
        assertThat(seen.toString()).doesNotContain("old news");
        reply(c, chat, parent, "peek").andExpect(status().isBadRequest());
        getAs(c, "/api/v1/messages/" + parent + "/thread").andExpect(status().isNotFound());
        JsonNode t = body(getAs(c, "/api/v1/messages/" + last.get("id").asString() + "/thread").andExpect(status().isOk()));
        assertThat(t.get("root").isNull()).isTrue();
        assertThat(t.toString()).doesNotContain("old news");
    }

    @Test
    void repeatingASendKeepsTheOriginalReply() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID p1 = msg(a, chat, "one"), p2 = msg(a, chat, "two");
        UUID cid = UUID.randomUUID();
        postAs(b, chatUrl(chat) + "/messages", json(Map.of("client_id", cid, "content", "r", "reply_to_id", p1))).andExpect(status().isCreated());
        JsonNode again = body(postAs(b, chatUrl(chat) + "/messages", json(Map.of("client_id", cid, "content", "r", "reply_to_id", p2))).andExpect(status().isOk()));
        assertThat(again.get("reply_to_id").asString()).isEqualTo(p1.toString());
        assertThat(messageCount(chat)).isEqualTo(3);
    }

    @Test
    void editingAReplyKeepsItsChain() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID parent = msg(a, chat, "A");
        UUID r = id(reply(b, chat, parent, "typo"));
        JsonNode edited = body(patchAs(b, "/api/v1/messages/" + r, json(Map.of("content", "fixed"))).andExpect(status().isOk()));
        assertThat(edited.get("content").asString()).isEqualTo("fixed");
        assertThat(edited.get("edited_at").isNull()).isFalse();
        assertThat(edited.get("reply_to_id").asString()).isEqualTo(parent.toString());
        assertThat(edited.get("thread_root_id").asString()).isEqualTo(parent.toString());
        assertThat(edited.get("reply_to").get("content").asString()).isEqualTo("A");
    }

    @Test
    void theAnnouncedEventCarriesIdsButNoQuote() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID parent = msg(a, chat, "private-ish");
        UUID r = id(reply(b, chat, parent, "x"));
        MessageCreated e = EventSpy.seen.stream().filter(m -> m.message().id().equals(r)).findFirst().orElseThrow();
        assertThat(e.message().replyToId()).isEqualTo(parent);
        assertThat(e.message().replyTo()).isNull();
    }

    @Test
    void theMainFeedIsNotAffectedByThreadsAndThreadsOpenFromAnyNode() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID root = msg(a, chat, "A");
        UUID other = msg(a, chat, "unrelated");
        UUID r1 = id(reply(b, chat, root, "B"));
        UUID r2 = id(reply(a, chat, r1, "C"));
        id(reply(b, chat, other, "other thread"));
        assertThat(feed(a, chat)).hasSize(5);
        for (UUID open : List.of(root, r1, r2)) {
            JsonNode t = body(getAs(b, "/api/v1/messages/" + open + "/thread").andExpect(status().isOk()));
            assertThat(t.get("root").get("id").asString()).isEqualTo(root.toString());
            assertThat(t.get("messages")).hasSize(2);
            assertThat(t.get("messages").get(0).get("id").asString()).isEqualTo(r1.toString());
            assertThat(t.get("messages").get(1).get("id").asString()).isEqualTo(r2.toString());
            assertThat(t.get("messages").get(1).get("reply_to").get("content").asString()).isEqualTo("B");
            assertThat(t.get("has_more").asBoolean()).isFalse();
        }
    }

    @Test
    void aThreadKeepsErasedMembersAndPagesFiftyAtATime() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID root = msg(a, chat, "A");
        UUID first = id(reply(b, chat, root, "r0"));
        for (int i = 1; i < 52; i++) {
            LocalSupabase.exec("""
                    insert into public.messages (conversation_id, sender_id, seq, client_id, content, reply_to_id, thread_root_id)
                    select ?, ?, c.last_seq + 1, gen_random_uuid(), 'r' || ?, ?, ? from public.conversations c where c.id = ?""", chat, b.id(), i, root, root, chat);
            LocalSupabase.exec("update public.conversations set last_seq = last_seq + 1 where id = ?", chat);
        }
        deleteAs(b, "/api/v1/messages/" + first).andExpect(status().isNoContent());
        JsonNode p1 = body(getAs(a, "/api/v1/messages/" + root + "/thread").andExpect(status().isOk()));
        assertThat(p1.get("messages")).hasSize(50);
        assertThat(p1.get("has_more").asBoolean()).isTrue();
        assertThat(p1.get("messages").get(0).get("deleted_at").isNull()).isFalse();
        assertThat(p1.get("messages").get(0).get("content").isNull()).isTrue();
        long lastSeq = p1.get("messages").get(49).get("seq").asLong();
        JsonNode p2 = body(getAs(a, "/api/v1/messages/" + root + "/thread?after=" + lastSeq).andExpect(status().isOk()));
        assertThat(p2.get("messages")).hasSize(2);
        assertThat(p2.get("has_more").asBoolean()).isFalse();
        assertThat(p2.get("root").isNull()).isTrue();
    }

    @Test
    void threadAccessIsChecked() throws Exception {
        User a = user(), b = user(), stranger = user();
        UUID chat = startChat(a, b);
        UUID root = msg(a, chat, "A");
        getAs(stranger, "/api/v1/messages/" + root + "/thread").andExpect(status().isNotFound());
        getAs(a, "/api/v1/messages/" + UUID.randomUUID() + "/thread").andExpect(status().isNotFound());
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/api/v1/messages/" + root + "/thread")).andExpect(status().isUnauthorized());
        getAs(a, "/api/v1/messages/" + root + "/thread?after=-1").andExpect(status().isBadRequest());
    }

    @Test
    void someoneWhoLeftSeesTheThreadOnlyUpToTheirLastMessage() throws Exception {
        User a = user(), b = user(), c = user();
        UUID chat = group(a, true, b, c);
        UUID root = msg(a, chat, "A");
        reply(b, chat, root, "before").andExpect(status().isCreated());
        deleteAs(c, chatUrl(chat) + "/members/" + c.id()).andExpect(status().isNoContent());
        reply(b, chat, root, "after").andExpect(status().isCreated());
        JsonNode t = body(getAs(c, "/api/v1/messages/" + root + "/thread").andExpect(status().isOk()));
        assertThat(t.get("messages")).hasSize(1);
        assertThat(t.get("messages").get(0).get("content").asString()).isEqualTo("before");
    }
}
