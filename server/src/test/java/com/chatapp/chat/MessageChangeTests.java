package com.chatapp.chat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.support.LocalSupabase;
import com.chatapp.support.SupabaseTestUsers.User;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.Executors;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Import;
import org.springframework.context.event.EventListener;
import tools.jackson.databind.JsonNode;

/** S3-3: PATCH/DELETE /api/v1/messages/{id}, what they erase, who is told, and GET /conversations/{id}/changes. */
@Import(MessageChangeTests.Listener.class)
class MessageChangeTests extends ChatTestBase {

    static final List<MessageChanged> events = new CopyOnWriteArrayList<>();

    @TestConfiguration
    static class Listener {
        @EventListener
        void on(MessageChanged e) {
            events.add(e);
        }
    }

    static final String CHATS = "/api/v1/conversations", MSGS = "/api/v1/messages/";

    UUID sendId(User u, UUID chat, String text) throws Exception {
        return UUID.fromString(body(send(u, chat, text).andExpect(status().isCreated())).get("id").asString());
    }

    UUID group(User admin, User... others) throws Exception {
        List<UUID> ids = new ArrayList<>();
        for (User o : others) ids.add(o.id());
        var r = postAs(admin, CHATS, json(Map.of("type", "group", "name", "G", "user_ids", ids)));
        return UUID.fromString(body(r.andExpect(status().isCreated())).get("id").asString());
    }

    String edit(UUID id, String text) {
        return json(Map.of("content", text));
    }

    void age(UUID msg, int minutes) {
        LocalSupabase.exec("update public.messages set created_at = now() - make_interval(mins => ?) where id = ?", minutes, msg);
    }

    long changeSeq(UUID chat) {
        return LocalSupabase.count("select change_seq from public.conversations where id = ?", chat);
    }

    JsonNode changes(User u, UUID chat, long since) throws Exception {
        return body(getAs(u, CHATS + "/" + chat + "/changes?since=" + since).andExpect(status().isOk()));
    }

    // ---- edit ----

    @Test
    void theSenderEditsAndEveryoneReadsTheNewTextWithEditedAt() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID m = sendId(a, chat, "helo");
        events.clear();
        var r = body(patchAs(a, MSGS + m, edit(m, "hello")).andExpect(status().isOk()));
        assertThat(r.get("content").asString()).isEqualTo("hello");
        assertThat(r.get("edited_at").isNull()).isFalse();
        assertThat(r.get("deleted_at").isNull()).isTrue();
        JsonNode seen = body(getAs(b, CHATS + "/" + chat + "/messages").andExpect(status().isOk())).get("messages").get(0);
        assertThat(seen.get("content").asString()).isEqualTo("hello");
        assertThat(seen.get("edited_at").isNull()).isFalse();
        assertThat(events).hasSize(1);
        assertThat(events.get(0).deleted()).isFalse();
        assertThat(events.get(0).memberIds()).containsExactlyInAnyOrder(a.id(), b.id());
        assertThat(events.get(0).changeSeq()).isEqualTo(1);
    }

    @Test
    void onlyTheSenderMayEdit() throws Exception {
        User a = user(), b = user(), outsider = user();
        UUID chat = startChat(a, b);
        UUID m = sendId(a, chat, "mine");
        patchAs(b, MSGS + m, edit(m, "x")).andExpect(status().isForbidden());
        patchAs(outsider, MSGS + m, edit(m, "x")).andExpect(status().isNotFound());
        patchAs(a, MSGS + UUID.randomUUID(), edit(m, "x")).andExpect(status().isNotFound());
        assertThat(LocalSupabase.query("select content from public.messages where id = ?", m)).isEqualTo("mine");
    }

    @Test
    void anEditNeedsToComeWithinOneHourOfSending() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID late = sendId(a, chat, "old"), ok = sendId(a, chat, "recent");
        age(late, 61);
        age(ok, 59);
        patchAs(a, MSGS + late, edit(late, "new")).andExpect(status().isConflict());
        patchAs(a, MSGS + ok, edit(ok, "new")).andExpect(status().isOk());
        assertThat(LocalSupabase.query("select content from public.messages where id = ?", late)).isEqualTo("old");
    }

    @Test
    void editingToTheSameTextChangesAndAnnouncesNothing() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID m = sendId(a, chat, "same");
        events.clear();
        var r = body(patchAs(a, MSGS + m, edit(m, "same")).andExpect(status().isOk()));
        assertThat(r.get("edited_at").isNull()).isTrue();
        assertThat(events).isEmpty();
        assertThat(changeSeq(chat)).isZero();
    }

    @Test
    void aBadTextIsRefusedLikeOnSending() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID m = sendId(a, chat, "fine");
        patchAs(a, MSGS + m, edit(m, "   ")).andExpect(status().isBadRequest());
        patchAs(a, MSGS + m, edit(m, "a".repeat(4001))).andExpect(status().isBadRequest());
        patchAs(a, MSGS + m, edit(m, "bad\u0000")).andExpect(status().isBadRequest());
        patchAs(a, MSGS + m, "{}").andExpect(status().isBadRequest());
        assertThat(LocalSupabase.query("select content from public.messages where id = ?", m)).isEqualTo("fine");
    }

    @Test
    void aMemberWhoLeftCannotEditButMayErase() throws Exception {
        User a = user(), b = user(), c = user();
        UUID chat = group(a, b, c);
        UUID m = sendId(b, chat, "before leaving");
        deleteAs(b, CHATS + "/" + chat + "/members/" + b.id()).andExpect(status().isNoContent());
        patchAs(b, MSGS + m, edit(m, "x")).andExpect(status().isForbidden());
        deleteAs(b, MSGS + m).andExpect(status().isNoContent());
        assertThat(LocalSupabase.query("select content from public.messages where id = ?", m)).isNull();
    }

    @Test
    void systemMessagesCannotBeEditedOrDeleted() throws Exception {
        User a = user(), b = user();
        UUID chat = group(a, b);
        UUID sys = UUID.fromString(LocalSupabase.query("select id from public.messages where conversation_id = ? and kind = 'system' limit 1", chat));
        patchAs(a, MSGS + sys, edit(sys, "x")).andExpect(status().isForbidden());
        deleteAs(a, MSGS + sys).andExpect(status().isForbidden());
        assertThat(LocalSupabase.count("select count(*) from public.messages where id = ? and deleted_at is null and content is not null", sys)).isEqualTo(1);
    }

    @Test
    void aDeletedMessageCannotBeEdited() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID m = sendId(a, chat, "gone");
        deleteAs(a, MSGS + m).andExpect(status().isNoContent());
        patchAs(a, MSGS + m, edit(m, "back")).andExpect(status().isNotFound());
    }

    // ---- delete ----

    @Test
    void deleteReallyErasesKeepsTheRowAndSeqAndIsHarmlessTwice() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID m1 = sendId(a, chat, "one");
        UUID m2 = sendId(a, chat, "secret");
        sendId(a, chat, "three");
        events.clear();
        deleteAs(a, MSGS + m2).andExpect(status().isNoContent());
        deleteAs(a, MSGS + m2).andExpect(status().isNoContent());
        assertThat(LocalSupabase.query("select content from public.messages where id = ?", m2)).isNull();
        assertThat(LocalSupabase.count("select count(*) from public.messages where id = ? and deleted_at is not null and seq = 2 and ciphertext is null", m2)).isEqualTo(1);
        assertThat(messageCount(chat)).isEqualTo(3);
        assertThat(lastSeq(chat)).isEqualTo(3);
        assertThat(events).hasSize(1); // the second call said nothing
        assertThat(changeSeq(chat)).isEqualTo(1);
        // History skips it for both people; the others keep their seq.
        for (User u : List.of(a, b)) {
            var seqs = new ArrayList<Long>();
            body(getAs(u, CHATS + "/" + chat + "/messages").andExpect(status().isOk())).get("messages").forEach(x -> seqs.add(x.get("seq").asLong()));
            assertThat(seqs).containsExactly(1L, 3L);
        }
        assertThat(m1).isNotNull();
    }

    @Test
    void theEventForADeleteCarriesOnlyIds() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID m = sendId(a, chat, "private words");
        events.clear();
        deleteAs(a, MSGS + m).andExpect(status().isNoContent());
        MessageChanged e = events.get(0);
        assertThat(e.deleted()).isTrue();
        assertThat(e.content()).isNull();
        assertThat(e.messageId()).isEqualTo(m);
        assertThat(e.toString()).doesNotContain("private words");
    }

    @Test
    void theChatListSkipsADeletedLastMessageAndItsUnreadCount() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        sendId(a, chat, "first");
        UUID last = sendId(a, chat, "last");
        assertThat(body(getAs(b, CHATS)).get(0).get("unread_count").asLong()).isEqualTo(2);
        deleteAs(a, MSGS + last).andExpect(status().isNoContent());
        JsonNode item = body(getAs(b, CHATS).andExpect(status().isOk())).get(0);
        assertThat(item.get("unread_count").asLong()).isEqualTo(1);
        assertThat(item.get("last_message").get("content").asString()).isEqualTo("first");
    }

    @Test
    void whoMayDeleteInAGroupAndIn1To1() throws Exception {
        User admin = user(), m1 = user(), m2 = user();
        UUID chat = group(admin, m1, m2);
        UUID byMember = sendId(m1, chat, "from member");
        deleteAs(m2, MSGS + byMember).andExpect(status().isForbidden());
        deleteAs(admin, MSGS + byMember).andExpect(status().isNoContent());
        // Someone who was never in the chat learns nothing.
        deleteAs(user(), MSGS + byMember).andExpect(status().isNotFound());
        // A removed admin may not delete any more.
        UUID other = sendId(m2, chat, "later");
        patchAs(admin, CHATS + "/" + chat + "/members/" + m1.id(), "{\"role\":\"admin\"}").andExpect(status().isOk());
        deleteAs(admin, CHATS + "/" + chat + "/members/" + admin.id()).andExpect(status().isNoContent());
        deleteAs(admin, MSGS + other).andExpect(status().isForbidden());
        // In a 1-1 only the sender.
        User a = user(), b = user();
        UUID direct = startChat(a, b);
        UUID dm = sendId(a, direct, "mine");
        deleteAs(b, MSGS + dm).andExpect(status().isForbidden());
        deleteAs(a, MSGS + dm).andExpect(status().isNoContent());
    }

    @Test
    void resendingADeletedMessagesClientIdDoesNotBringItBack() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID cid = UUID.randomUUID();
        UUID m = UUID.fromString(body(send(a, chat, cid, "oops").andExpect(status().isCreated())).get("id").asString());
        deleteAs(a, MSGS + m).andExpect(status().isNoContent());
        var again = body(send(a, chat, cid, "oops").andExpect(status().isOk()));
        assertThat(again.get("id").asString()).isEqualTo(m.toString());
        assertThat(again.get("content").isNull()).isTrue();
        assertThat(again.get("deleted_at").isNull()).isFalse();
        assertThat(messageCount(chat)).isEqualTo(1);
    }

    @Test
    void anEditAndADeleteRacingEndErased() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        for (int i = 0; i < 5; i++) {
            UUID m = sendId(a, chat, "v0");
            var pool = Executors.newFixedThreadPool(2);
            var e = pool.submit(() -> patchAs(a, MSGS + m, edit(m, "v1")).andReturn().getResponse().getStatus());
            var d = pool.submit(() -> deleteAs(a, MSGS + m).andReturn().getResponse().getStatus());
            int es = e.get(), ds = d.get();
            pool.shutdown();
            assertThat(ds).isEqualTo(204);
            assertThat(es).isIn(200, 404);
            assertThat(LocalSupabase.query("select content from public.messages where id = ?", m)).isNull();
            assertThat(LocalSupabase.count("select count(*) from public.messages where id = ? and deleted_at is not null", m)).isEqualTo(1);
        }
    }

    // ---- who is told ----

    @Test
    void editsGoOnlyToActiveMembersButDeletesStillReachPeopleWhoLeft() throws Exception {
        User a = user(), b = user(), c = user();
        UUID chat = group(a, b, c);
        UUID m = sendId(a, chat, "hi");
        deleteAs(c, CHATS + "/" + chat + "/members/" + c.id()).andExpect(status().isNoContent());
        events.clear();
        patchAs(a, MSGS + m, edit(m, "hello")).andExpect(status().isOk());
        assertThat(events.get(0).memberIds()).containsExactlyInAnyOrder(a.id(), b.id());
        deleteAs(a, MSGS + m).andExpect(status().isNoContent());
        assertThat(events.get(1).memberIds()).containsExactlyInAnyOrder(a.id(), b.id(), c.id());
        assertThat(events.get(1).deleted()).isTrue();
    }

    // ---- reconnect ----

    @Test
    void changesSinceACounterListsEditsAndDeletesOnlyOnceEach() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        long start = body(getAs(b, CHATS + "/" + chat + "/messages").andExpect(status().isOk())).get("change_seq").asLong();
        assertThat(start).isZero();
        UUID m1 = sendId(a, chat, "one"), m2 = sendId(a, chat, "two");
        patchAs(a, MSGS + m1, edit(m1, "ONE")).andExpect(status().isOk());
        patchAs(a, MSGS + m1, edit(m1, "ONE!")).andExpect(status().isOk());
        deleteAs(a, MSGS + m2).andExpect(status().isNoContent());
        JsonNode all = changes(b, chat, 0);
        assertThat(all.get("change_seq").asLong()).isEqualTo(3);
        assertThat(all.get("has_more").asBoolean()).isFalse();
        JsonNode list = all.get("messages");
        assertThat(list).hasSize(2); // one entry per message, as it is now
        assertThat(list.get(0).get("id").asString()).isEqualTo(m1.toString());
        assertThat(list.get(0).get("content").asString()).isEqualTo("ONE!");
        assertThat(list.get(0).get("changed_seq").asLong()).isEqualTo(2);
        assertThat(list.get(1).get("id").asString()).isEqualTo(m2.toString());
        assertThat(list.get(1).get("content").isNull()).isTrue();
        assertThat(list.get(1).get("deleted_at").isNull()).isFalse();
        // Caught up: nothing, and the counter stays.
        JsonNode none = changes(b, chat, 3);
        assertThat(none.get("messages")).isEmpty();
        assertThat(none.get("change_seq").asLong()).isEqualTo(3);
        assertThat(changes(b, chat, 2).get("messages")).hasSize(1);
        getAs(user(), CHATS + "/" + chat + "/changes?since=0").andExpect(status().isNotFound());
        getAs(b, CHATS + "/" + chat + "/changes").andExpect(status().isBadRequest());
        getAs(b, CHATS + "/" + chat + "/changes?since=-1").andExpect(status().isBadRequest());
    }

    @Test
    void changesPageWhenThereAreMany() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        seed(chat, a, 60);
        LocalSupabase.exec("update public.messages set changed_seq = seq, edited_at = now() where conversation_id = ?", chat);
        LocalSupabase.exec("update public.conversations set change_seq = 60 where id = ?", chat);
        JsonNode first = changes(b, chat, 0);
        assertThat(first.get("messages")).hasSize(50);
        assertThat(first.get("has_more").asBoolean()).isTrue();
        assertThat(first.get("change_seq").asLong()).isEqualTo(50); // resume from here
        JsonNode rest = changes(b, chat, 50);
        assertThat(rest.get("messages")).hasSize(10);
        assertThat(rest.get("has_more").asBoolean()).isFalse();
        assertThat(rest.get("change_seq").asLong()).isEqualTo(60);
    }

    @Test
    void changesNeverSendEditTextToPeopleWhoLeftButStillSendDeletes() throws Exception {
        User a = user(), b = user();
        UUID chat = group(a, b);
        UUID early = sendId(a, chat, "early");
        deleteAs(b, CHATS + "/" + chat + "/members/" + b.id()).andExpect(status().isNoContent());
        UUID late = sendId(a, chat, "late");
        patchAs(a, MSGS + early, edit(early, "EARLY")).andExpect(status().isOk());
        patchAs(a, MSGS + late, edit(late, "LATE")).andExpect(status().isOk());
        assertThat(changes(b, chat, 0).get("messages")).isEmpty();
        deleteAs(a, MSGS + early).andExpect(status().isNoContent());
        JsonNode list = changes(b, chat, 0).get("messages");
        assertThat(list).hasSize(1);
        assertThat(list.get(0).get("id").asString()).isEqualTo(early.toString());
        assertThat(list.get(0).get("content").isNull()).isTrue();
        assertThat(list.get(0).get("deleted_at").isNull()).isFalse();
    }
}
