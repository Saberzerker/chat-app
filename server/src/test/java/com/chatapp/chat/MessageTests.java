package com.chatapp.chat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.support.LocalSupabase;
import com.chatapp.support.SupabaseTestUsers.User;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.ResultActions;
import tools.jackson.databind.JsonNode;

class MessageTests extends ChatTestBase {

    static final String BASE = "/api/v1/conversations/";

    List<Long> seqs(ResultActions r) throws Exception {
        List<Long> out = new ArrayList<>();
        for (JsonNode m : body(r.andExpect(status().isOk())).get("messages")) {
            out.add(m.get("seq").asLong());
        }
        return out;
    }

    // ---- sending ----

    @Test
    void sendsInOrderAndReturnsTheMessage() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID cid = UUID.randomUUID();
        JsonNode m1 = body(send(a, chat, cid, "one").andExpect(status().isCreated()));
        JsonNode m2 = body(send(b, chat, "two").andExpect(status().isCreated()));
        assertThat(m1.propertyNames()).containsExactlyInAnyOrder(
                "id", "conversation_id", "sender_id", "seq", "client_id", "kind", "content", "created_at", "status", "edited_at", "deleted_at", "changed_seq", "attachments",
                "reply_to_id", "thread_root_id", "forwarded_from_user_id", "forwarded_from_conversation_id", "reply_to", "forwarded_from");
        assertThat(m1.get("seq").asLong()).isEqualTo(1);
        assertThat(m2.get("seq").asLong()).isEqualTo(2);
        assertThat(m1.get("client_id").asString()).isEqualTo(cid.toString());
        assertThat(m1.get("sender_id").asString()).isEqualTo(a.id().toString());
        assertThat(m1.get("kind").asString()).isEqualTo("text");
        assertThat(lastSeq(chat)).isEqualTo(2);
    }

    @Test
    void textIsStoredExactlyAsWritten() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        List<String> texts = List.of("  padded \n with\r\nnewlines\n\n ", "<script>alert(1)</script> & <b>x</b> &amp;",
                "emoji \uD83D\uDC68\u200D\uD83D\uDC69\u200D\uD83D\uDC67 \uD83C\uDDEE\uD83C\uDDF3", "\u0645\u0631\u062D\u0628\u0627 \u05E9\u05DC\u05D5\u05DD \u200F(abc)",
                "tab\there \\ \" ' \u0001");
        for (String t : texts) {
            assertThat(body(send(a, chat, t).andExpect(status().isCreated())).get("content").asString()).isEqualTo(t);
        }
        JsonNode page = body(getAs(b, BASE + chat + "/messages").andExpect(status().isOk())).get("messages");
        for (int i = 0; i < texts.size(); i++) {
            assertThat(page.get(i).get("content").asString()).isEqualTo(texts.get(i));
        }
    }

    @Test
    void badTextIsRefusedAndUsesNoSeq() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        List<String> bad = List.of("", " ", "\n\t ", "\u00A0", "\u2003\u3000", "\u200B\u200F", "\u3164", "a\u0000b", "\u0000",
                "x".repeat(4001), "\uD83D\uDE00".repeat(4001));
        for (String t : bad) {
            send(a, chat, t).andExpect(status().isBadRequest());
        }
        String cid = UUID.randomUUID().toString();
        for (String raw : new String[] {"{}", "{\"client_id\":\"" + cid + "\"}", "{\"client_id\":\"" + cid + "\",\"content\":null}",
                "{\"content\":\"hi\"}", "{\"client_id\":\"nope\",\"content\":\"hi\"}", "[]", "not json", "", "{\"client_id\":\"" + cid + "\",\"content\":\"lone \\ud800 surrogate\"}"}) {
            postAs(a, BASE + chat + "/messages", raw).andExpect(status().isBadRequest());
        }
        assertThat(lastSeq(chat)).isZero();
        assertThat(messageCount(chat)).isZero();
        send(a, chat, "x".repeat(4000)).andExpect(status().isCreated());
        send(a, chat, "\uD83D\uDE00".repeat(4000)).andExpect(status().isCreated()); // the limit counts characters, not UTF-16 units
        assertThat(lastSeq(chat)).isEqualTo(2);
    }

    @Test
    void retryingAClientIdReturnsTheOriginalAndUsesNoSeq() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID cid = UUID.randomUUID();
        JsonNode first = body(send(a, chat, cid, "hello").andExpect(status().isCreated()));
        JsonNode again = body(send(a, chat, cid, "hello").andExpect(status().isOk()));
        JsonNode changed = body(send(a, chat, cid, "different text").andExpect(status().isOk()));
        assertThat(again).isEqualTo(first);
        assertThat(changed).isEqualTo(first);
        assertThat(lastSeq(chat)).isEqualTo(1);
        assertThat(messageCount(chat)).isEqualTo(1);
        // Someone else may use the same value: client_id is unique per sender.
        send(b, chat, cid, "from b").andExpect(status().isCreated());
    }

    @Test
    void clientIdFromAnotherChatIsAnErrorThatRevealsNothing() throws Exception {
        User a = user(), b = user(), c = user();
        UUID one = startChat(a, b), two = startChat(a, c);
        UUID cid = UUID.randomUUID();
        send(a, one, cid, "in one").andExpect(status().isCreated());
        var res = send(a, two, cid, "in two").andExpect(status().isConflict()).andReturn().getResponse();
        assertThat(res.getContentAsString()).doesNotContain(one.toString()).doesNotContain("in one");
        assertThat(lastSeq(two)).isZero();
        assertThat(messageCount(two)).isZero();
    }

    @Test
    void sameClientIdInTwoChatsAtOnceSavesOneAndLeavesNoGap() throws Exception {
        var pool = Executors.newFixedThreadPool(2);
        try {
            for (int round = 0; round < 5; round++) {
                User a = user(), b = user(), c = user();
                UUID one = startChat(a, b), two = startChat(a, c);
                UUID cid = UUID.randomUUID();
                List<Callable<Integer>> calls = List.of(
                        () -> send(a, one, cid, "x").andReturn().getResponse().getStatus(),
                        () -> send(a, two, cid, "x").andReturn().getResponse().getStatus());
                List<Integer> codes = new ArrayList<>();
                for (Future<Integer> f : pool.invokeAll(calls)) {
                    codes.add(f.get());
                }
                assertThat(codes).containsExactlyInAnyOrder(201, 409);
                assertThat(lastSeq(one) + lastSeq(two)).isEqualTo(1);
                assertThat(messageCount(one) + messageCount(two)).isEqualTo(1);
            }
        } finally {
            pool.shutdown();
        }
    }

    @Test
    void sameMessageTwiceAtOnceSavesOnceWithoutUsingANumber() throws Exception {
        var pool = Executors.newFixedThreadPool(8);
        try {
            for (int round = 0; round < 5; round++) {
                User a = user(), b = user();
                UUID chat = startChat(a, b);
                UUID cid = UUID.randomUUID();
                List<Callable<String>> calls = new ArrayList<>();
                for (int i = 0; i < 8; i++) {
                    calls.add(() -> {
                        var r = send(a, chat, cid, "dup").andReturn().getResponse();
                        assertThat(r.getStatus()).isIn(200, 201);
                        return LocalSupabase.JSON.readTree(r.getContentAsString()).get("id").asString();
                    });
                }
                List<String> ids = new ArrayList<>();
                for (Future<String> f : pool.invokeAll(calls)) {
                    ids.add(f.get());
                }
                assertThat(ids).containsOnly(ids.get(0));
                assertThat(lastSeq(chat)).isEqualTo(1);
                assertThat(messageCount(chat)).isEqualTo(1);
                send(b, chat, "next").andExpect(status().isCreated());
                assertThat(lastSeq(chat)).isEqualTo(2);
            }
        } finally {
            pool.shutdown();
        }
    }

    @Test
    void simultaneousMessagesGetUnbrokenSeqNumbers() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        var pool = Executors.newFixedThreadPool(10);
        try {
            List<Callable<Integer>> calls = new ArrayList<>();
            for (int i = 0; i < 40; i++) {
                User who = i % 2 == 0 ? a : b;
                String text = "m" + i;
                calls.add(() -> send(who, chat, text).andReturn().getResponse().getStatus());
            }
            for (Future<Integer> f : pool.invokeAll(calls)) {
                assertThat(f.get()).isEqualTo(201);
            }
        } finally {
            pool.shutdown();
        }
        assertThat(lastSeq(chat)).isEqualTo(40);
        assertThat(LocalSupabase.count("select count(distinct seq) from public.messages where conversation_id = ? and seq between 1 and 40", chat)).isEqualTo(40);
        assertThat(messageCount(chat)).isEqualTo(40);
    }

    @Test
    void outsiderCannotSendAndNothingIsSaved() throws Exception {
        User a = user(), b = user(), outsider = user();
        UUID chat = startChat(a, b);
        send(outsider, chat, "let me in").andExpect(status().isNotFound());
        assertThat(messageCount(chat)).isZero();
        assertThat(lastSeq(chat)).isZero();
    }

    @Test
    void aMemberWhoLeftCannotSendButCanReadUpToTheirLastMessage() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        seed(chat, a, 4);
        LocalSupabase.exec("update public.conversation_members set left_at_seq = 3 where conversation_id = ? and user_id = ?", chat, b.id());
        send(b, chat, "still here?").andExpect(status().isForbidden());
        assertThat(lastSeq(chat)).isEqualTo(4);
        assertThat(seqs(getAs(b, BASE + chat + "/messages"))).containsExactly(1L, 2L, 3L);
        send(a, chat, "a can").andExpect(status().isCreated());
    }

    // ---- reading ----

    @Test
    void pagesBackwardAndForwardWithoutGaps() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        seed(chat, a, 120);
        String m = BASE + chat + "/messages";
        JsonNode latest = body(getAs(b, m).andExpect(status().isOk()));
        assertThat(latest.propertyNames()).containsExactlyInAnyOrder("messages", "has_more", "change_seq");
        assertThat(latest.get("has_more").asBoolean()).isTrue();
        assertThat(seqs(getAs(b, m))).isEqualTo(range(71, 120));
        assertThat(seqs(getAs(b, m + "?before=71"))).isEqualTo(range(21, 70));
        assertThat(body(getAs(b, m + "?before=71")).get("has_more").asBoolean()).isTrue();
        assertThat(seqs(getAs(b, m + "?before=21"))).isEqualTo(range(1, 20));
        assertThat(body(getAs(b, m + "?before=21")).get("has_more").asBoolean()).isFalse();
        assertThat(seqs(getAs(b, m + "?before=1"))).isEmpty();

        // A client far behind catches up page by page.
        List<Long> all = new ArrayList<>();
        long cursor = 0;
        for (int guard = 0; guard < 10; guard++) {
            JsonNode page = body(getAs(b, m + "?after=" + cursor).andExpect(status().isOk()));
            assertThat(page.get("messages").size()).isLessThanOrEqualTo(50);
            for (JsonNode x : page.get("messages")) {
                all.add(x.get("seq").asLong());
            }
            if (!page.get("has_more").asBoolean()) {
                break;
            }
            cursor = all.get(all.size() - 1);
        }
        assertThat(all).isEqualTo(range(1, 120));
        assertThat(seqs(getAs(b, m + "?after=120"))).isEmpty();
        assertThat(body(getAs(b, m + "?after=120")).get("has_more").asBoolean()).isFalse();
        assertThat(seqs(getAs(b, m + "?after=115"))).isEqualTo(range(116, 120));
    }

    @Test
    void badCursorsAreRefused() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        String m = BASE + chat + "/messages";
        for (String q : new String[] {"?before=1&after=1", "?before=-1", "?after=-1", "?before=abc", "?after=1.5"}) {
            getAs(a, m + q).andExpect(status().isBadRequest());
        }
        getAs(a, m + "?after=" + Long.MAX_VALUE).andExpect(status().isOk());
        getAs(a, m + "?before=" + Long.MAX_VALUE).andExpect(status().isOk());
    }

    @Test
    void readingRespectsHistoryFromAndLeftAt() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        seed(chat, a, 10);
        LocalSupabase.exec("update public.conversation_members set history_from_seq = 4, left_at_seq = 8 where conversation_id = ? and user_id = ?", chat, b.id());
        String m = BASE + chat + "/messages";
        assertThat(seqs(getAs(b, m))).isEqualTo(range(4, 8));
        assertThat(seqs(getAs(b, m + "?before=100"))).isEqualTo(range(4, 8));
        assertThat(seqs(getAs(b, m + "?before=5"))).containsExactly(4L);
        assertThat(seqs(getAs(b, m + "?after=0"))).isEqualTo(range(4, 8));
        assertThat(seqs(getAs(b, m + "?after=7"))).containsExactly(8L);
        assertThat(seqs(getAs(b, m + "?after=8"))).isEmpty();
        assertThat(seqs(getAs(a, m))).isEqualTo(range(1, 10));
    }

    @Test
    void deletedMessagesAreSkipped() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        seed(chat, a, 5);
        LocalSupabase.exec("update public.messages set deleted_at = now() where conversation_id = ? and seq = 3", chat);
        assertThat(seqs(getAs(b, BASE + chat + "/messages"))).containsExactly(1L, 2L, 4L, 5L);
    }

    static List<Long> range(long from, long to) {
        List<Long> r = new ArrayList<>();
        for (long i = from; i <= to; i++) {
            r.add(i);
        }
        return r;
    }
}
