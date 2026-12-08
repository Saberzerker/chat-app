package com.chatapp.chat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.support.LocalSupabase;
import com.chatapp.support.SupabaseTestUsers.User;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Import;
import org.springframework.context.event.EventListener;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;
import tools.jackson.databind.JsonNode;

/** Ticks: PUT /conversations/{id}/receipts, the status each sender sees, and the live events. */
@Import(ReceiptTests.Listener.class)
class ReceiptTests extends ChatTestBase {

    static final List<ReceiptsChanged> events = new CopyOnWriteArrayList<>();

    @TestConfiguration
    static class Listener {
        @EventListener
        void on(ReceiptsChanged e) {
            events.add(e);
        }
    }

    static final String CHATS = "/api/v1/conversations";

    ResultActions receipts(User u, UUID chat, String json) throws Exception {
        return mvc.perform(put(CHATS + "/" + chat + "/receipts").header("Authorization", "Bearer " + u.token())
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    ResultActions receipts(User u, UUID chat, Long delivered, Long read) throws Exception {
        Map<String, Object> m = new java.util.LinkedHashMap<>();
        if (delivered != null) m.put("delivered_seq", delivered);
        if (read != null) m.put("read_seq", read);
        return receipts(u, chat, json(m));
    }

    long[] cursors(UUID chat, User u) {
        return new long[] {
            LocalSupabase.count("select delivered_seq from public.conversation_members where conversation_id = ? and user_id = ?", chat, u.id()),
            LocalSupabase.count("select read_seq from public.conversation_members where conversation_id = ? and user_id = ?", chat, u.id())};
    }

    UUID group(User admin, User... others) throws Exception {
        return group(false, admin, others);
    }

    UUID group(boolean historyOpen, User admin, User... others) throws Exception {
        List<UUID> ids = new ArrayList<>();
        for (User o : others) ids.add(o.id());
        var r = postAs(admin, CHATS, json(Map.of("type", "group", "name", "G", "user_ids", ids, "history_open", historyOpen)));
        return UUID.fromString(body(r.andExpect(status().isCreated())).get("id").asString());
    }

    JsonNode message(User viewer, UUID chat, long seq) throws Exception {
        for (JsonNode m : body(getAs(viewer, CHATS + "/" + chat + "/messages").andExpect(status().isOk())).get("messages")) {
            if (m.get("seq").asLong() == seq) return m;
        }
        throw new AssertionError("no message " + seq);
    }

    String tick(User viewer, UUID chat, long seq) throws Exception {
        JsonNode s = message(viewer, chat, seq).get("status");
        return s == null || s.isNull() ? null : s.asString();
    }

    // ---- the call ----

    @Test
    void raisesBothCountersAndReadImpliesDelivered() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        seed(chat, a, 5);
        var r = body(receipts(b, chat, null, 3L).andExpect(status().isOk()));
        assertThat(r.get("delivered_seq").asLong()).isEqualTo(3);
        assertThat(r.get("read_seq").asLong()).isEqualTo(3);
        r = body(receipts(b, chat, 5L, null).andExpect(status().isOk()));
        assertThat(r.get("delivered_seq").asLong()).isEqualTo(5);
        assertThat(r.get("read_seq").asLong()).isEqualTo(3);
        assertThat(cursors(chat, b)).containsExactly(5, 3);
        // delivered below read is lifted to read
        r = body(receipts(b, chat, 1L, 4L).andExpect(status().isOk()));
        assertThat(cursors(chat, b)).containsExactly(5, 4);
    }

    @Test
    void countersNeverGoDownAndALowerValueChangesNothing() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        seed(chat, a, 5);
        receipts(b, chat, 4L, 4L).andExpect(status().isOk());
        var r = body(receipts(b, chat, 2L, 1L).andExpect(status().isOk()));
        assertThat(r.get("delivered_seq").asLong()).isEqualTo(4);
        assertThat(r.get("read_seq").asLong()).isEqualTo(4);
        assertThat(cursors(chat, b)).containsExactly(4, 4);
    }

    @Test
    void neverGoesPastTheNewestMessageThePersonMaySee() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        seed(chat, a, 3);
        var r = body(receipts(b, chat, 99L, 99L).andExpect(status().isOk()));
        assertThat(r.get("delivered_seq").asLong()).isEqualTo(3);
        assertThat(r.get("read_seq").asLong()).isEqualTo(3);
        assertThat(cursors(chat, b)).containsExactly(3, 3);
        receipts(b, chat, Long.MAX_VALUE, null).andExpect(status().isOk());
        assertThat(cursors(chat, b)).containsExactly(3, 3);
    }

    @Test
    void refusesBadBodiesAndStrangersAndAnonymous() throws Exception {
        User a = user(), b = user(), x = user();
        UUID chat = startChat(a, b);
        seed(chat, a, 2);
        receipts(b, chat, "{}").andExpect(status().isBadRequest());
        receipts(b, chat, "").andExpect(status().isBadRequest());
        receipts(b, chat, "{\"read_seq\":-1}").andExpect(status().isBadRequest());
        receipts(b, chat, "{\"delivered_seq\":null}").andExpect(status().isBadRequest());
        receipts(x, chat, 1L, 1L).andExpect(status().isNotFound());
        receipts(b, UUID.randomUUID(), 1L, 1L).andExpect(status().isNotFound());
        mvc.perform(put(CHATS + "/" + chat + "/receipts").contentType(MediaType.APPLICATION_JSON).content("{\"read_seq\":1}"))
                .andExpect(status().isUnauthorized());
        assertThat(cursors(chat, b)).containsExactly(0, 0);
    }

    @Test
    void someoneWhoLeftCannotMoveTheirCounters() throws Exception {
        User a = user(), b = user(), c = user();
        UUID chat = group(a, b, c);
        seed(chat, a, 3);
        receipts(b, chat, 2L, 2L).andExpect(status().isOk());
        deleteAs(b, CHATS + "/" + chat + "/members/" + b.id()).andExpect(status().isNoContent());
        seed(chat, a, 2);
        receipts(b, chat, 5L, 5L).andExpect(status().isForbidden());
        receipts(b, chat, 99L, null).andExpect(status().isForbidden());
        assertThat(cursors(chat, b)).containsExactly(2, 2);
    }

    @Test
    void aHigherValueFromAnOlderRequestBeatsALowerOneArrivingLater() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        seed(chat, a, 60);
        var pool = Executors.newFixedThreadPool(16);
        List<Future<?>> fs = new ArrayList<>();
        for (long v = 1; v <= 60; v++) {
            long n = v;
            fs.add(pool.submit(() -> {
                receipts(b, chat, n, n).andExpect(status().isOk());
                return null;
            }));
        }
        for (Future<?> f : fs) f.get();
        pool.shutdown();
        assertThat(cursors(chat, b)).containsExactly(60, 60);
    }

    // ---- what the sender sees ----

    @Test
    void aSenderSeesSentThenDeliveredThenReadInAOneToOne() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        send(a, chat, "one").andExpect(status().isCreated());
        send(b, chat, "two").andExpect(status().isCreated());
        assertThat(tick(a, chat, 1)).isEqualTo("sent");
        assertThat(tick(a, chat, 2)).isNull(); // not a's own message
        assertThat(tick(b, chat, 1)).isNull();
        receipts(b, chat, 1L, null).andExpect(status().isOk());
        assertThat(tick(a, chat, 1)).isEqualTo("delivered");
        receipts(b, chat, null, 1L).andExpect(status().isOk());
        assertThat(tick(a, chat, 1)).isEqualTo("read");
        receipts(a, chat, null, 2L).andExpect(status().isOk());
        assertThat(tick(b, chat, 2)).isEqualTo("read");
    }

    @Test
    void inAGroupEveryOtherMemberMustPassTheMessage() throws Exception {
        User a = user(), b = user(), c = user();
        UUID chat = group(a, b, c);
        send(a, chat, "hi").andExpect(status().isCreated()); // seq 2 (1 = created)
        receipts(b, chat, 2L, 2L).andExpect(status().isOk());
        assertThat(tick(a, chat, 2)).isEqualTo("sent");
        receipts(c, chat, 2L, null).andExpect(status().isOk());
        assertThat(tick(a, chat, 2)).isEqualTo("delivered");
        receipts(c, chat, null, 2L).andExpect(status().isOk());
        assertThat(tick(a, chat, 2)).isEqualTo("read");
    }

    @Test
    void aLeaverStopsCountingAndANewMemberOnlyCountsForMessagesTheirWindowHolds() throws Exception {
        User a = user(), b = user(), c = user(), d = user();
        UUID chat = group(a, b, c);
        send(a, chat, "m2").andExpect(status().isCreated());
        receipts(b, chat, 2L, 2L).andExpect(status().isOk());
        assertThat(tick(a, chat, 2)).isEqualTo("sent"); // c has not seen it
        deleteAs(c, CHATS + "/" + chat + "/members/" + c.id()).andExpect(status().isNoContent());
        assertThat(tick(a, chat, 2)).isEqualTo("read"); // c no longer counts
        postAs(a, CHATS + "/" + chat + "/members", json(Map.of("user_ids", List.of(d.id())))).andExpect(status().isOk());
        assertThat(tick(a, chat, 2)).isEqualTo("read"); // d's window (closed history) starts later
        send(a, chat, "later").andExpect(status().isCreated()); // seq 5
        receipts(b, chat, 5L, 5L).andExpect(status().isOk());
        assertThat(tick(a, chat, 5)).isEqualTo("sent"); // d counts for this one
        receipts(d, chat, 5L, 4L).andExpect(status().isOk());
        assertThat(tick(a, chat, 5)).isEqualTo("delivered");
        receipts(d, chat, null, 5L).andExpect(status().isOk());
        assertThat(tick(a, chat, 5)).isEqualTo("read");
    }

    /** Everyone reads message 2, then c is added (history open or closed): the message must stay "read" whatever c's cursors say. */
    void joiningLaterNeverChangesEarlierTicks(boolean historyOpen) throws Exception {
        User a = user(), b = user(), c = user();
        UUID chat = group(historyOpen, a, b);
        send(a, chat, "before").andExpect(status().isCreated()); // 2
        receipts(b, chat, 2L, 2L).andExpect(status().isOk());
        assertThat(tick(a, chat, 2)).isEqualTo("read");
        postAs(a, CHATS + "/" + chat + "/members", json(Map.of("user_ids", List.of(c.id())))).andExpect(status().isOk());
        assertThat(tick(a, chat, 2)).isEqualTo("read"); // c's cursor starts at the add message, past 2, and does not matter
        // the other way round: nobody has read it yet, c's cursor must not help
        send(a, chat, "after").andExpect(status().isCreated()); // 4
        receipts(b, chat, 4L, 4L).andExpect(status().isOk());
        assertThat(tick(a, chat, 4)).isEqualTo("sent"); // c counts for it and has not delivered it
        receipts(c, chat, 4L, 4L).andExpect(status().isOk());
        assertThat(tick(a, chat, 4)).isEqualTo("read");
        // a message b has not read, sent before c came, is not made "read" by c reading everything
        UUID chat2 = group(historyOpen, a, b);
        send(a, chat2, "unread by b").andExpect(status().isCreated()); // 2
        postAs(a, CHATS + "/" + chat2 + "/members", json(Map.of("user_ids", List.of(c.id())))).andExpect(status().isOk());
        receipts(c, chat2, 99L, 99L).andExpect(status().isOk());
        assertThat(tick(a, chat2, 2)).isEqualTo("sent");
    }

    @Test
    void addedLaterWithHistoryOpenDoesNotChangeEarlierTicks() throws Exception {
        joiningLaterNeverChangesEarlierTicks(true);
    }

    @Test
    void addedLaterWithHistoryClosedDoesNotChangeEarlierTicks() throws Exception {
        joiningLaterNeverChangesEarlierTicks(false);
    }

    @Test
    void someoneWhoLeftAndCameBackOnlyCountsForMessagesSentAfterTheyCameBack() throws Exception {
        User a = user(), b = user(), c = user();
        UUID chat = group(true, a, b, c);
        send(a, chat, "m2").andExpect(status().isCreated());
        receipts(b, chat, 2L, 2L).andExpect(status().isOk());
        receipts(c, chat, 2L, 2L).andExpect(status().isOk());
        assertThat(tick(a, chat, 2)).isEqualTo("read");
        deleteAs(c, CHATS + "/" + chat + "/members/" + c.id()).andExpect(status().isNoContent()); // 3
        send(a, chat, "while away").andExpect(status().isCreated()); // 4
        receipts(b, chat, 4L, 4L).andExpect(status().isOk());
        postAs(a, CHATS + "/" + chat + "/members", json(Map.of("user_ids", List.of(c.id())))).andExpect(status().isOk()); // 5
        assertThat(tick(a, chat, 2)).isEqualTo("read"); // c's return changes nothing before it
        assertThat(tick(a, chat, 4)).isEqualTo("read"); // c was not a member when it was sent
        send(a, chat, "after return").andExpect(status().isCreated()); // 6
        receipts(b, chat, 6L, 6L).andExpect(status().isOk());
        assertThat(tick(a, chat, 6)).isEqualTo("sent");
        receipts(c, chat, 6L, 6L).andExpect(status().isOk());
        assertThat(tick(a, chat, 6)).isEqualTo("read");
    }

    @Test
    void ticksEventsGoOnlyToSendersOfMessagesTheActorWasAMemberFor() throws Exception {
        User a = user(), b = user(), c = user();
        UUID chat = group(true, a, b);
        send(a, chat, "early").andExpect(status().isCreated()); // 2
        postAs(a, CHATS + "/" + chat + "/members", json(Map.of("user_ids", List.of(c.id())))).andExpect(status().isOk()); // 3
        send(b, chat, "late").andExpect(status().isCreated()); // 4
        events.clear();
        receipts(c, chat, 99L, 99L).andExpect(status().isOk());
        assertThat(events.get(0).tickRecipients()).containsExactly(b.id()); // a's message 2 predates c
    }

    @Test
    void aMessageWithNobodyToReadItStaysSent() throws Exception {
        User a = user(), b = user();
        UUID chat = group(a, b);
        send(a, chat, "x").andExpect(status().isCreated());
        deleteAs(b, CHATS + "/" + chat + "/members/" + b.id()).andExpect(status().isNoContent());
        assertThat(tick(a, chat, 2)).isEqualTo("sent");
    }

    @Test
    void membersShowEachOthersCursorsAndWindowForReload() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        seed(chat, a, 4);
        receipts(b, chat, 4L, 3L).andExpect(status().isOk());
        for (JsonNode m : body(getAs(a, CHATS + "/" + chat).andExpect(status().isOk())).get("members")) {
            if (m.get("id").asString().equals(b.id().toString())) {
                assertThat(m.get("delivered_seq").asLong()).isEqualTo(4);
                assertThat(m.get("read_seq").asLong()).isEqualTo(3);
                assertThat(m.get("joined_at").asString()).isNotBlank();
                return;
            }
        }
        throw new AssertionError("b missing");
    }

    @Test
    void unreadCountFollowsReadSeq() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        seed(chat, a, 5);
        assertThat(item(b, chat).get("unread_count").asLong()).isEqualTo(5);
        receipts(b, chat, null, 3L).andExpect(status().isOk());
        assertThat(item(b, chat).get("unread_count").asLong()).isEqualTo(2);
        receipts(b, chat, null, 5L).andExpect(status().isOk());
        assertThat(item(b, chat).get("unread_count").asLong()).isEqualTo(0);
    }

    JsonNode item(User u, UUID chat) throws Exception {
        for (JsonNode i : body(getAs(u, CHATS))) {
            if (i.get("id").asString().equals(chat.toString())) return i;
        }
        throw new AssertionError("not listed");
    }

    // ---- live ----

    @Test
    void aChangeIsAnnouncedOnceWithTheNewCursorsAndTheUnreadCountAndASkippedOneIsNot() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        seed(chat, a, 4);
        events.clear();
        receipts(b, chat, 2L, 2L).andExpect(status().isOk());
        assertThat(events).hasSize(1);
        ReceiptsChanged e = events.get(0);
        assertThat(e.conversationId()).isEqualTo(chat);
        assertThat(e.userId()).isEqualTo(b.id());
        assertThat(e.deliveredSeq()).isEqualTo(2);
        assertThat(e.readSeq()).isEqualTo(2);
        assertThat(e.unreadCount()).isEqualTo(2);
        assertThat(e.tickRecipients()).containsExactly(a.id());
        // nothing changes: lower, equal, empty-effect
        receipts(b, chat, 1L, 1L).andExpect(status().isOk());
        receipts(b, chat, 2L, 2L).andExpect(status().isOk());
        receipts(b, chat, 99L, null).andExpect(status().isOk()); // clamps to 4: this one changes delivered
        assertThat(events).hasSize(2);
        for (int i = 0; i < 50; i++) receipts(b, chat, 4L, null).andExpect(status().isOk());
        assertThat(events).hasSize(2);
    }

    @Test
    void onlyPeopleWithAMessageTheChangeMovedAreToldAboutTicks() throws Exception {
        User a = user(), b = user(), c = user(), d = user();
        UUID chat = group(a, b, c, d); // seq 1 = created (sent by a, a system message)
        send(b, chat, "from b").andExpect(status().isCreated()); // 2
        send(c, chat, "from c").andExpect(status().isCreated()); // 3
        send(a, chat, "from a").andExpect(status().isCreated()); // 4
        events.clear();
        receipts(d, chat, 2L, 2L).andExpect(status().isOk());
        assertThat(events.get(0).tickRecipients()).containsExactly(b.id());
        receipts(d, chat, 4L, 4L).andExpect(status().isOk());
        assertThat(events.get(1).tickRecipients()).containsExactlyInAnyOrder(c.id(), a.id());
        assertThat(events.get(1).unreadCount()).isEqualTo(0);
        // a's own movement tells nobody about their own message
        receipts(c, chat, 4L, 4L).andExpect(status().isOk());
        assertThat(events.get(2).tickRecipients()).containsExactlyInAnyOrder(b.id(), a.id());
    }

    @Test
    void someoneWhoLeftIsNotToldAboutTicks() throws Exception {
        User a = user(), b = user(), c = user();
        UUID chat = group(a, b, c);
        send(a, chat, "x").andExpect(status().isCreated());
        send(b, chat, "y").andExpect(status().isCreated());
        deleteAs(b, CHATS + "/" + chat + "/members/" + b.id()).andExpect(status().isNoContent());
        events.clear();
        receipts(c, chat, 3L, 3L).andExpect(status().isOk());
        assertThat(events.get(0).tickRecipients()).containsExactly(a.id());
    }
}
