package com.chatapp.chat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.support.LocalSupabase;
import com.chatapp.support.SupabaseTestUsers.User;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.ResultActions;
import tools.jackson.databind.JsonNode;

/** S4-3 (A11 checklist): search in one chat. Hidden and erased messages never appear; prefixes; paging; odd characters; mentions. */
class SearchTests extends ChatTestBase {

    ResultActions search(User u, UUID chat, Object query, Integer limit, Integer offset) throws Exception {
        Map<String, Object> m = new java.util.HashMap<>();
        m.put("query", query);
        if (limit != null) m.put("limit", limit);
        if (offset != null) m.put("offset", offset);
        return postAs(u, "/api/v1/conversations/" + chat + "/search", json(m));
    }

    List<String> texts(JsonNode res) {
        List<String> out = new ArrayList<>();
        for (JsonNode r : res.get("results")) out.add(r.get("content").asString());
        return out;
    }

    List<String> find(User u, UUID chat, String q) throws Exception {
        return texts(body(search(u, chat, q, null, null).andExpect(status().isOk())));
    }

    UUID group(User admin, String name, boolean historyOpen, User... others) throws Exception {
        List<UUID> ids = new ArrayList<>();
        for (User o : others) ids.add(o.id());
        var r = postAs(admin, "/api/v1/conversations", json(Map.of("type", "group", "name", name, "user_ids", ids, "history_open", historyOpen)));
        return UUID.fromString(body(r.andExpect(status().isCreated())).get("id").asString());
    }

    // ---- search ----

    @Test
    void prefixMatchingNewestFirstAndSearchIsPerChat() throws Exception {
        User a = user(), b = user(), c = user();
        UUID chat = startChat(a, b), other = startChat(a, c);
        send(a, chat, "hello world").andExpect(status().isCreated());
        send(b, chat, "say HELLO again").andExpect(status().isCreated());
        send(a, chat, "nothing here").andExpect(status().isCreated());
        send(a, other, "hello from another chat").andExpect(status().isCreated());
        assertThat(find(b, chat, "hel")).containsExactly("say HELLO again", "hello world");
        assertThat(find(b, chat, "hello wor")).containsExactly("hello world");
        JsonNode res = body(search(a, chat, "hel", null, null).andExpect(status().isOk()));
        assertThat(res.get("total_count").asInt()).isEqualTo(2);
        assertThat(res.get("has_more").asBoolean()).isFalse();
        assertThat(res.get("results").get(0).has("seq")).isTrue();
    }

    @Test
    void erasedMessagesAndSystemMessagesNeverAppear() throws Exception {
        User a = user(), b = user();
        UUID chat = group(a, "G", true, b);
        UUID gone = UUID.fromString(body(send(a, chat, "secret plan").andExpect(status().isCreated())).get("id").asString());
        send(a, chat, "secret garden").andExpect(status().isCreated());
        assertThat(find(b, chat, "secret")).hasSize(2);
        deleteAs(a, "/api/v1/messages/" + gone).andExpect(status().isNoContent());
        assertThat(find(b, chat, "secret")).containsExactly("secret garden");
        // The group's own "created" system message holds the name's words in its JSON; it must not be found.
        assertThat(find(a, chat, "event")).isEmpty();
        assertThat(find(a, chat, "created")).isEmpty();
    }

    @Test
    void anEditedMessageIsFoundByItsNewTextOnly() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID id = UUID.fromString(body(send(a, chat, "apples").andExpect(status().isCreated())).get("id").asString());
        patchAs(a, "/api/v1/messages/" + id, json(Map.of("content", "bananas"))).andExpect(status().isOk());
        assertThat(find(b, chat, "apples")).isEmpty();
        assertThat(find(b, chat, "banan")).containsExactly("bananas");
    }

    @Test
    void onlyMembersSearchAndTheyOnlyFindWhatTheyMaySee() throws Exception {
        User a = user(), b = user(), late = user(), out = user();
        UUID chat = group(a, "G", false, b); // closed history
        send(a, chat, "before the newcomer").andExpect(status().isCreated());
        postAs(a, "/api/v1/conversations/" + chat + "/members", json(Map.of("user_ids", List.of(late.id())))).andExpect(status().isOk());
        send(a, chat, "after the newcomer").andExpect(status().isCreated());
        assertThat(find(late, chat, "newcomer")).containsExactly("after the newcomer");
        assertThat(find(b, chat, "newcomer")).hasSize(2);
        search(out, chat, "newcomer", null, null).andExpect(status().isNotFound());
        search(out, UUID.randomUUID(), "newcomer", null, null).andExpect(status().isNotFound());
        // Someone who left keeps searching what they saw, and nothing newer.
        deleteAs(b, "/api/v1/conversations/" + chat + "/members/" + b.id()).andExpect(status().isNoContent());
        send(a, chat, "newcomer after b left").andExpect(status().isCreated());
        assertThat(find(b, chat, "newcomer")).hasSize(2);
    }

    @Test
    void emptyOddAndTooLongQueries() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        send(a, chat, "bug fix shipped").andExpect(status().isCreated());
        for (Object bad : new Object[] {"", "   ", "!!! ??? @@@", "x".repeat(201)}) {
            search(a, chat, bad, null, null).andExpect(status().isBadRequest());
        }
        postAs(a, "/api/v1/conversations/" + chat + "/search", "{}").andExpect(status().isBadRequest());
        search(a, chat, "bug", 0, null).andExpect(status().isBadRequest());
        search(a, chat, "bug", 51, null).andExpect(status().isBadRequest());
        search(a, chat, "bug", null, -1).andExpect(status().isBadRequest());
        // Special characters become spaces; quotes, colons and tsquery operators cannot break the query.
        assertThat(find(b, chat, "bug@fix")).containsExactly("bug fix shipped");
        for (String q : List.of("bug' & | ! ( ) :* <->", "bug\\", "\"bug\"", "fix:*", "'; drop table messages; --bug")) {
            search(a, chat, q, null, null).andExpect(status().isOk());
        }
        assertThat(find(a, chat, "bug; fix")).containsExactly("bug fix shipped");
        assertThat(find(a, chat, "héllo wörld")).isEmpty();
    }

    @Test
    void pagingIsByOffsetAndStopsAtTheCap() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        for (int i = 0; i < 7; i++) send(a, chat, "page item " + i).andExpect(status().isCreated());
        JsonNode p1 = body(search(a, chat, "item", 3, 0).andExpect(status().isOk()));
        JsonNode p2 = body(search(a, chat, "item", 3, 3).andExpect(status().isOk()));
        JsonNode p3 = body(search(a, chat, "item", 3, 6).andExpect(status().isOk()));
        assertThat(texts(p1)).containsExactly("page item 6", "page item 5", "page item 4");
        assertThat(texts(p2)).containsExactly("page item 3", "page item 2", "page item 1");
        assertThat(texts(p3)).containsExactly("page item 0");
        assertThat(p1.get("has_more").asBoolean()).isTrue();
        assertThat(p3.get("has_more").asBoolean()).isFalse();
        assertThat(p3.get("total_count").asInt()).isEqualTo(7);
        assertThat(texts(body(search(a, chat, "item", 3, 7).andExpect(status().isOk())))).isEmpty();
        assertThat(texts(body(search(a, chat, "item", 3, 5000).andExpect(status().isOk())))).isEmpty();
    }

    @Test
    void onlyTheLastNinetyDaysAreSearched() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        send(a, chat, "ancient news").andExpect(status().isCreated());
        send(a, chat, "fresh news").andExpect(status().isCreated());
        LocalSupabase.exec("update public.messages set created_at = now() - interval '91 days' where conversation_id = ?::uuid and content = 'ancient news'", chat);
        assertThat(find(b, chat, "news")).containsExactly("fresh news");
    }

    @Test
    void oneSearchAtATimePerPersonAndASlowOneIsCut() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        send(a, chat, "quick").andExpect(status().isCreated());
        var pool = java.util.concurrent.Executors.newFixedThreadPool(8);
        try {
            List<java.util.concurrent.Future<Integer>> runs = new ArrayList<>();
            for (int i = 0; i < 8; i++) runs.add(pool.submit(() -> search(a, chat, "qui", null, null).andReturn().getResponse().getStatus()));
            for (var f : runs) assertThat(f.get()).isEqualTo(200);
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void aSearchHitCanBeOpenedInPlaceWithAround() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        seed(chat, a, 100);
        JsonNode mid = body(getAs(b, "/api/v1/conversations/" + chat + "/messages?around=50").andExpect(status().isOk()));
        List<Long> seqs = new ArrayList<>();
        for (JsonNode m : mid.get("messages")) seqs.add(m.get("seq").asLong());
        assertThat(seqs).contains(50L).isSorted();
        assertThat(seqs.get(0)).isLessThan(50L);
        assertThat(seqs.get(seqs.size() - 1)).isGreaterThan(50L);
        assertThat(seqs.size()).isLessThanOrEqualTo(51);
        assertThat(mid.get("has_more").asBoolean()).isTrue();
        assertThat(mid.get("has_more_after").asBoolean()).isTrue();
        JsonNode top = body(getAs(b, "/api/v1/conversations/" + chat + "/messages?around=100").andExpect(status().isOk()));
        assertThat(top.get("has_more_after").asBoolean()).isFalse();
        getAs(b, "/api/v1/conversations/" + chat + "/messages?around=5&before=3").andExpect(status().isBadRequest());
        getAs(user(), "/api/v1/conversations/" + chat + "/messages?around=5").andExpect(status().isNotFound());
    }

    // ---- mentions ----

    long mentions(UUID chat) {
        return LocalSupabase.count("select count(*) from public.message_mentions mm join public.messages m on m.id = mm.message_id where m.conversation_id = ?::uuid", chat);
    }

    String name(User u) {
        return LocalSupabase.query("select username from public.profiles where id = ?::uuid", u.id());
    }

    @Test
    void mentionsAreReadFromTheTextForCurrentMembersOnly() throws Exception {
        User a = user(), b = user(), c = user(), outsider = user();
        UUID chat = group(a, "G", true, b, c);
        UUID m1 = UUID.fromString(body(send(a, chat, "hi @" + name(b) + " and @" + name(outsider) + " and @" + name(a) + ", mail x@" + name(c) + ".com").andExpect(status().isCreated())).get("id").asString());
        // b is in the chat; the outsider is not; the sender never counts; an address is no mention.
        assertThat(LocalSupabase.query("select string_agg(user_id::text, ',') from public.message_mentions where message_id = ?::uuid", m1)).isEqualTo(b.id().toString());
        // Names match without case.
        send(a, chat, "@" + name(c).toUpperCase() + " look").andExpect(status().isCreated());
        assertThat(mentions(chat)).isEqualTo(2);
        // Someone who left cannot be mentioned.
        deleteAs(c, "/api/v1/conversations/" + chat + "/members/" + c.id()).andExpect(status().isNoContent());
        send(a, chat, "@" + name(c) + " are you there").andExpect(status().isCreated());
        assertThat(mentions(chat)).isEqualTo(2);
    }

    @Test
    void editingChangesMentionsAndErasingRemovesThem() throws Exception {
        User a = user(), b = user(), c = user();
        UUID chat = group(a, "G", true, b, c);
        UUID id = UUID.fromString(body(send(a, chat, "@" + name(b) + " ping").andExpect(status().isCreated())).get("id").asString());
        patchAs(a, "/api/v1/messages/" + id, json(Map.of("content", "@" + name(c) + " ping"))).andExpect(status().isOk());
        assertThat(LocalSupabase.query("select string_agg(user_id::text, ',') from public.message_mentions where message_id = ?::uuid", id)).isEqualTo(c.id().toString());
        deleteAs(a, "/api/v1/messages/" + id).andExpect(status().isNoContent());
        assertThat(mentions(chat)).isZero();
    }

    @Test
    void mentionsAreFoundByNameInTheTextToo() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        send(a, chat, "@" + name(b) + " dinner?").andExpect(status().isCreated());
        assertThat(find(a, chat, name(b))).hasSize(1);
    }
}
