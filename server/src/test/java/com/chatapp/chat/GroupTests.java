package com.chatapp.chat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.support.LocalSupabase;
import com.chatapp.support.SupabaseTestUsers.User;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.stream.StreamSupport;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Import;
import org.springframework.context.event.EventListener;
import tools.jackson.databind.JsonNode;

/** Groups: who may do what, what each person can see, system messages, live events and the races between them. */
@Import(GroupTests.Listener.class)
class GroupTests extends ChatTestBase {

    static final List<MessageCreated> messageEvents = new CopyOnWriteArrayList<>();
    static final List<ChatChanged> chatEvents = new CopyOnWriteArrayList<>();

    @TestConfiguration
    static class Listener {
        @EventListener
        void on(MessageCreated e) {
            messageEvents.add(e);
        }

        @EventListener
        void on(ChatChanged e) {
            chatEvents.add(e);
        }
    }

    static final String CHATS = "/api/v1/conversations";

    // ---- helpers ----

    UUID group(User admin, String name, boolean historyOpen, User... others) throws Exception {
        List<UUID> ids = new ArrayList<>();
        for (User o : others) ids.add(o.id());
        var r = postAs(admin, CHATS, json(Map.of("type", "group", "name", name, "user_ids", ids, "history_open", historyOpen)));
        return UUID.fromString(body(r.andExpect(status().isCreated())).get("id").asString());
    }

    void add(User admin, UUID chat, User... who) throws Exception {
        List<UUID> ids = new ArrayList<>();
        for (User o : who) ids.add(o.id());
        postAs(admin, CHATS + "/" + chat + "/members", json(Map.of("user_ids", ids))).andExpect(status().isOk());
    }

    JsonNode messages(User u, UUID chat) throws Exception {
        return body(getAs(u, CHATS + "/" + chat + "/messages").andExpect(status().isOk())).get("messages");
    }

    List<Long> seqs(User u, UUID chat) throws Exception {
        return StreamSupport.stream(messages(u, chat).spliterator(), false).map(m -> m.get("seq").asLong()).toList();
    }

    List<String> texts(User u, UUID chat) throws Exception {
        return StreamSupport.stream(messages(u, chat).spliterator(), false)
                .filter(m -> m.get("kind").asString().equals("text")).map(m -> m.get("content").asString()).toList();
    }

    JsonNode event(JsonNode message) {
        assertThat(message.get("kind").asString()).isEqualTo("system");
        return LocalSupabase.JSON.readTree(message.get("content").asString());
    }

    JsonNode last(User u, UUID chat) throws Exception {
        JsonNode m = messages(u, chat);
        return m.get(m.size() - 1);
    }

    List<String> memberIds(JsonNode detail) {
        return StreamSupport.stream(detail.get("members").spliterator(), false).map(m -> m.get("id").asString()).toList();
    }

    JsonNode detail(User u, UUID chat) throws Exception {
        return body(getAs(u, CHATS + "/" + chat).andExpect(status().isOk()));
    }

    String roleOf(UUID chat, User u) {
        return LocalSupabase.query("select role from public.conversation_members where conversation_id = ? and user_id = ?", chat, u.id());
    }

    JsonNode listItem(User u, UUID chat) throws Exception {
        for (JsonNode i : body(getAs(u, CHATS))) {
            if (i.get("id").asString().equals(chat.toString())) return i;
        }
        throw new AssertionError("chat not in list");
    }

    // ---- creating ----

    @Test
    void creatingAGroupMakesTheCreatorAdminAndPostsACreatedMessage() throws Exception {
        User a = user(), b = user(), c = user();
        var r = postAs(a, CHATS, json(Map.of("type", "group", "name", "Team 🚀", "user_ids", List.of(b.id(), c.id(), a.id(), b.id()))));
        r.andExpect(status().isCreated());
        JsonNode d = body(r);
        UUID chat = UUID.fromString(d.get("id").asString());
        assertThat(d.get("type").asString()).isEqualTo("group");
        assertThat(d.get("name").asString()).isEqualTo("Team 🚀");
        assertThat(d.get("history_open").asBoolean()).isFalse();
        assertThat(d.get("members")).hasSize(3);
        assertThat(d.get("members").get(0).get("id").asString()).isEqualTo(a.id().toString());
        assertThat(d.get("members").get(0).get("role").asString()).isEqualTo("admin");
        assertThat(roleOf(chat, b)).isEqualTo("member");
        JsonNode m = messages(b, chat).get(0);
        assertThat(m.get("seq").asLong()).isEqualTo(1);
        JsonNode e = event(m);
        assertThat(e.get("event").asString()).isEqualTo("created");
        assertThat(e.get("actor_id").asString()).isEqualTo(a.id().toString());
        assertThat(e.get("name").asString()).isEqualTo("Team 🚀");
        assertThat(e.get("user_ids")).hasSize(2);
        // It is in everyone's list, with the name, and a system message is not unread.
        JsonNode item = listItem(b, chat);
        assertThat(item.get("name").asString()).isEqualTo("Team 🚀");
        assertThat(item.get("other_user").isNull()).isTrue();
        assertThat(item.get("last_message").get("kind").asString()).isEqualTo("system");
        assertThat(item.get("unread_count").asInt()).isZero();
    }

    @Test
    void creatingRefusesBadNamesBadListsAndUnknownPeople() throws Exception {
        User a = user(), b = user();
        for (String name : new String[] {"", "   ", "​", "a\u0000b", "x".repeat(GroupService.MAX_NAME + 1)}) {
            postAs(a, CHATS, json(Map.of("type", "group", "name", name, "user_ids", List.of(b.id())))).andExpect(status().isBadRequest());
        }
        postAs(a, CHATS, json(Map.of("type", "group", "user_ids", List.of(b.id())))).andExpect(status().isBadRequest());
        postAs(a, CHATS, json(Map.of("type", "group", "name", "g"))).andExpect(status().isBadRequest());
        postAs(a, CHATS, json(Map.of("type", "group", "name", "g", "user_ids", List.of()))).andExpect(status().isCreated());
        List<UUID> many = new ArrayList<>();
        for (int i = 0; i <= GroupService.MAX_ADD; i++) many.add(UUID.randomUUID());
        postAs(a, CHATS, json(Map.of("type", "group", "name", "g", "user_ids", many))).andExpect(status().isBadRequest());
        long before = LocalSupabase.count("select count(*) from public.conversations where created_by = ?", a.id());
        postAs(a, CHATS, json(Map.of("type", "group", "name", "g", "user_ids", List.of(b.id(), UUID.randomUUID())))).andExpect(status().isNotFound());
        assertThat(LocalSupabase.count("select count(*) from public.conversations where created_by = ?", a.id())).isEqualTo(before);
        // The 1-1 call is as before.
        postAs(a, CHATS, json(Map.of("type", "direct", "user_id", b.id()))).andExpect(status().isCreated());
    }

    // ---- who may manage ----

    @Test
    void onlyAdminsManageAndOutsidersSeeNothing() throws Exception {
        User a = user(), b = user(), c = user(), out = user();
        UUID chat = group(a, "g", false, b);
        String m = CHATS + "/" + chat + "/members";
        patchAs(b, CHATS + "/" + chat, "{\"name\":\"x\"}").andExpect(status().isForbidden());
        patchAs(b, CHATS + "/" + chat, "{\"history_open\":true}").andExpect(status().isForbidden());
        postAs(b, m, json(Map.of("user_ids", List.of(c.id())))).andExpect(status().isForbidden());
        patchAs(b, m + "/" + b.id(), "{\"role\":\"admin\"}").andExpect(status().isForbidden());
        deleteAs(b, m + "/" + a.id()).andExpect(status().isForbidden());
        patchAs(out, CHATS + "/" + chat, "{\"name\":\"x\"}").andExpect(status().isNotFound());
        postAs(out, m, json(Map.of("user_ids", List.of(out.id())))).andExpect(status().isNotFound());
        deleteAs(out, m + "/" + b.id()).andExpect(status().isNotFound());
        deleteAs(out, m + "/" + out.id()).andExpect(status().isNotFound());
        getAs(out, CHATS + "/" + chat).andExpect(status().isNotFound());
        assertThat(detail(a, chat).get("name").asString()).isEqualTo("g");
        assertThat(memberIds(detail(a, chat))).hasSize(2);
        assertThat(seqs(a, chat)).containsExactly(1L);
    }

    @Test
    void directChatsCannotBeRenamedJoinedOrLeft() throws Exception {
        User a = user(), b = user(), c = user();
        UUID chat = startChat(a, b);
        patchAs(a, CHATS + "/" + chat, "{\"name\":\"x\"}").andExpect(status().isBadRequest());
        postAs(a, CHATS + "/" + chat + "/members", json(Map.of("user_ids", List.of(c.id())))).andExpect(status().isBadRequest());
        deleteAs(a, CHATS + "/" + chat + "/members/" + a.id()).andExpect(status().isBadRequest());
        deleteAs(a, CHATS + "/" + chat + "/members/" + b.id()).andExpect(status().isBadRequest());
        patchAs(a, CHATS + "/" + chat + "/members/" + b.id(), "{\"role\":\"admin\"}").andExpect(status().isBadRequest());
        assertThat(LocalSupabase.count("select count(*) from public.conversation_members where conversation_id = ?", chat)).isEqualTo(2);
        assertThat(detail(a, chat).get("name").isNull()).isTrue();
    }

    // ---- rename and history setting ----

    @Test
    void renamingPostsAMessageAndSameNameDoesNothing() throws Exception {
        User a = user(), b = user();
        UUID chat = group(a, "old", false, b);
        patchAs(a, CHATS + "/" + chat, "{\"name\":\"new\"}").andExpect(status().isOk());
        JsonNode e = event(last(b, chat));
        assertThat(e.get("event").asString()).isEqualTo("renamed");
        assertThat(e.get("name").asString()).isEqualTo("new");
        assertThat(e.get("actor_id").asString()).isEqualTo(a.id().toString());
        patchAs(a, CHATS + "/" + chat, "{\"name\":\"new\"}").andExpect(status().isOk());
        assertThat(seqs(b, chat)).containsExactly(1L, 2L);
        assertThat(detail(b, chat).get("name").asString()).isEqualTo("new");
        patchAs(a, CHATS + "/" + chat, "{}").andExpect(status().isBadRequest());
        patchAs(a, CHATS + "/" + chat, "{\"name\":\" \"}").andExpect(status().isBadRequest());
        patchAs(a, CHATS + "/" + chat, "{\"name\":null}").andExpect(status().isBadRequest());
    }

    @Test
    void historySettingOnlyAffectsLaterJoins() throws Exception {
        User a = user(), b = user(), c = user(), d = user();
        UUID chat = group(a, "g", false, b);
        send(a, chat, "one").andExpect(status().isCreated());
        add(a, chat, c);                                     // closed: c sees nothing older
        patchAs(a, CHATS + "/" + chat, "{\"history_open\":true}").andExpect(status().isOk());
        assertThat(detail(a, chat).get("history_open").asBoolean()).isTrue();
        add(a, chat, d);                                     // open: d sees everything
        assertThat(texts(c, chat)).isEmpty();
        assertThat(texts(d, chat)).containsExactly("one");
        assertThat(seqs(d, chat).get(0)).isEqualTo(1L);
        assertThat(seqs(c, chat).get(0)).isEqualTo(3L);      // created=1, one=2, "added c"=3
        assertThat(event(messages(c, chat).get(0)).get("event").asString()).isEqualTo("added");
        // Closing it again does not hide anything from d.
        patchAs(a, CHATS + "/" + chat, "{\"history_open\":false}").andExpect(status().isOk());
        assertThat(texts(d, chat)).containsExactly("one");
        // A new member's old messages do not count as unread.
        assertThat(listItem(d, chat).get("unread_count").asInt()).isZero();
        send(a, chat, "two").andExpect(status().isCreated());
        assertThat(listItem(d, chat).get("unread_count").asInt()).isEqualTo(1);
    }

    // ---- adding ----

    @Test
    void addingTwiceAddsOnceAndAnUnknownProfileAddsNobody() throws Exception {
        User a = user(), b = user(), c = user();
        UUID chat = group(a, "g", false, b);
        String m = CHATS + "/" + chat + "/members";
        postAs(a, m, json(Map.of("user_ids", List.of(c.id(), c.id(), b.id())))).andExpect(status().isOk());
        postAs(a, m, json(Map.of("user_ids", List.of(c.id(), b.id())))).andExpect(status().isOk());
        assertThat(memberIds(detail(a, chat))).hasSize(3);
        assertThat(seqs(a, chat)).containsExactly(1L, 2L);   // one "added" for c only; the repeat said nothing
        JsonNode e = event(last(a, chat));
        assertThat(e.get("event").asString()).isEqualTo("added");
        assertThat(e.get("user_ids")).hasSize(1);
        assertThat(e.get("user_ids").get(0).asString()).isEqualTo(c.id().toString());
        User d = user();
        postAs(a, m, json(Map.of("user_ids", List.of(d.id(), UUID.randomUUID())))).andExpect(status().isNotFound());
        assertThat(memberIds(detail(a, chat))).hasSize(3);
        postAs(a, m, json(Map.of("user_ids", List.of()))).andExpect(status().isBadRequest());
        postAs(a, m, "{}").andExpect(status().isBadRequest());
        List<UUID> many = new ArrayList<>();
        for (int i = 0; i <= GroupService.MAX_ADD; i++) many.add(UUID.randomUUID());
        postAs(a, m, json(Map.of("user_ids", many))).andExpect(status().isBadRequest());
    }

    @Test
    void aGroupHasAMemberLimit() throws Exception {
        User a = user(), extra = user();
        UUID chat = group(a, "g", false);
        UUID tag = UUID.randomUUID();
        try {
            bulkMembers(chat, GroupService.MAX_MEMBERS - 1, tag);
            postAs(a, CHATS + "/" + chat + "/members", json(Map.of("user_ids", List.of(extra.id())))).andExpect(status().isConflict());
            assertThat(LocalSupabase.count("select count(*) from public.conversation_members where conversation_id = ?", chat)).isEqualTo(GroupService.MAX_MEMBERS);
        } finally {
            LocalSupabase.exec("delete from auth.users where email like ?", "bulk-" + tag + "-%");
        }
    }

    /** n extra members (with their own profiles) inserted directly, as active members of the chat. */
    static void bulkMembers(UUID chat, int n, UUID tag) {
        LocalSupabase.exec("""
                with u as (insert into auth.users (id, email) select gen_random_uuid(), 'bulk-' || ? || '-' || g || '@example.test'
                           from generate_series(1, ?) g returning id),
                     p as (insert into public.profiles (id, username, display_name) select id, 'b' || replace(id::text, '-', ''), 'Bulk' from u returning id)
                insert into public.conversation_members (conversation_id, user_id, history_from_seq, read_seq) select ?, id, 1, 0 from p""",
                tag.toString(), n, chat);
    }

    // ---- removing and leaving ----

    @Test
    void aRemovedPersonKeepsWhatTheyCouldSeeAndSeesNothingNewer() throws Exception {
        User a = user(), b = user(), c = user();
        UUID chat = group(a, "Old name", false, b, c);
        send(a, chat, "before").andExpect(status().isCreated());       // seq 2
        deleteAs(a, CHATS + "/" + chat + "/members/" + b.id()).andExpect(status().isNoContent()); // seq 3
        long left = LocalSupabase.count("select left_at_seq from public.conversation_members where conversation_id = ? and user_id = ?", chat, b.id());
        assertThat(left).isEqualTo(3);
        send(a, chat, "after").andExpect(status().isCreated());        // seq 4
        patchAs(a, CHATS + "/" + chat, "{\"name\":\"New name\"}").andExpect(status().isOk()); // 5
        add(a, chat, user());                                          // 6
        // b reads up to and including their own removal, read-only.
        assertThat(seqs(b, chat)).containsExactly(1L, 2L, 3L);
        JsonNode e = event(last(b, chat));
        assertThat(e.get("event").asString()).isEqualTo("removed");
        assertThat(e.get("user_id").asString()).isEqualTo(b.id().toString());
        assertThat(e.get("actor_id").asString()).isEqualTo(a.id().toString());
        getAs(b, CHATS + "/" + chat + "/messages?after=3").andExpect(status().isOk());
        assertThat(body(getAs(b, CHATS + "/" + chat + "/messages?after=3")).get("messages")).isEmpty();
        send(b, chat, "hello?").andExpect(status().isForbidden());
        // Details and the list are frozen at the removal.
        JsonNode d = detail(b, chat);
        assertThat(d.get("name").asString()).isEqualTo("Old name");
        assertThat(d.get("left_at_seq").asLong()).isEqualTo(3);
        assertThat(memberIds(d)).containsExactly(a.id().toString(), b.id().toString(), c.id().toString());
        assertThat(d.get("history_open").isNull()).isTrue();
        JsonNode item = listItem(b, chat);
        assertThat(item.get("name").asString()).isEqualTo("Old name");
        assertThat(item.get("left_at_seq").asLong()).isEqualTo(3);
        assertThat(item.get("last_message").get("seq").asLong()).isEqualTo(3);
        assertThat(item.get("unread_count").asInt()).isEqualTo(1);    // "before" only; system messages never count
        // Everyone else sees the new world.
        JsonNode now = detail(c, chat);
        assertThat(now.get("name").asString()).isEqualTo("New name");
        assertThat(memberIds(now)).doesNotContain(b.id().toString()).hasSize(3);
        // The removed person cannot manage anything.
        patchAs(b, CHATS + "/" + chat, "{\"name\":\"mine\"}").andExpect(status().isForbidden());
        postAs(b, CHATS + "/" + chat + "/members", json(Map.of("user_ids", List.of(b.id())))).andExpect(status().isForbidden());
    }

    @Test
    void removingAgainAndLeavingAgainAreHarmless() throws Exception {
        User a = user(), b = user(), c = user();
        UUID chat = group(a, "g", false, b, c);
        String bm = CHATS + "/" + chat + "/members/" + b.id();
        deleteAs(a, bm).andExpect(status().isNoContent());
        deleteAs(a, bm).andExpect(status().isNoContent());
        deleteAs(b, bm).andExpect(status().isNoContent());
        deleteAs(c, CHATS + "/" + chat + "/members/" + c.id()).andExpect(status().isNoContent());
        deleteAs(c, CHATS + "/" + chat + "/members/" + c.id()).andExpect(status().isNoContent());
        assertThat(seqs(a, chat)).containsExactly(1L, 2L, 3L);     // created, removed b, c left
        deleteAs(a, CHATS + "/" + chat + "/members/" + UUID.randomUUID()).andExpect(status().isNotFound());
        assertThat(event(last(a, chat)).get("event").asString()).isEqualTo("left");
    }

    @Test
    void leavingKeepsReadAccessUpToTheLeftMessageAndItIsTheirsToSee() throws Exception {
        User a = user(), b = user();
        UUID chat = group(a, "g", false, b);
        send(b, chat, "bye").andExpect(status().isCreated());
        deleteAs(b, CHATS + "/" + chat + "/members/" + b.id()).andExpect(status().isNoContent());
        send(a, chat, "later").andExpect(status().isCreated());
        assertThat(seqs(b, chat)).containsExactly(1L, 2L, 3L);
        assertThat(event(last(b, chat)).get("event").asString()).isEqualTo("left");
        send(b, chat, "still?").andExpect(status().isForbidden());
    }

    @Test
    void whenTheLastAdminLeavesTheLongestStandingMemberBecomesAdmin() throws Exception {
        User a = user(), b = user(), c = user(), d = user();
        UUID chat = group(a, "g", false, b, c);
        add(a, chat, d);
        LocalSupabase.exec("update public.conversation_members set joined_at = now() - interval '1 day' where conversation_id = ? and user_id = ?", chat, c.id());
        deleteAs(a, CHATS + "/" + chat + "/members/" + a.id()).andExpect(status().isNoContent());
        assertThat(roleOf(chat, c)).isEqualTo("admin");
        assertThat(roleOf(chat, b)).isEqualTo("member");
        List<JsonNode> tail = new ArrayList<>();
        messages(b, chat).forEach(tail::add);
        assertThat(event(tail.get(tail.size() - 2)).get("event").asString()).isEqualTo("left");
        JsonNode promoted = event(tail.get(tail.size() - 1));
        assertThat(promoted.get("event").asString()).isEqualTo("made_admin");
        assertThat(promoted.get("user_id").asString()).isEqualTo(c.id().toString());
        // The one who left does not see the promotion.
        assertThat(seqs(a, chat).get(seqs(a, chat).size() - 1)).isEqualTo(tail.get(tail.size() - 2).get("seq").asLong());
        // With another admin around, leaving promotes nobody.
        patchAs(c, CHATS + "/" + chat + "/members/" + b.id(), "{\"role\":\"admin\"}").andExpect(status().isOk());
        deleteAs(c, CHATS + "/" + chat + "/members/" + c.id()).andExpect(status().isNoContent());
        assertThat(roleOf(chat, d)).isEqualTo("member");
        assertThat(roleOf(chat, b)).isEqualTo("admin");
    }

    @Test
    void theLastMemberLeavingLeavesAnEmptyGroupNobodyCanUse() throws Exception {
        User a = user(), b = user();
        UUID chat = group(a, "g", false);
        deleteAs(a, CHATS + "/" + chat + "/members/" + a.id()).andExpect(status().isNoContent());
        assertThat(LocalSupabase.count("select count(*) from public.conversation_members where conversation_id = ? and left_at_seq is null", chat)).isZero();
        postAs(a, CHATS + "/" + chat + "/members", json(Map.of("user_ids", List.of(b.id())))).andExpect(status().isForbidden());
    }

    // ---- admins ----

    @Test
    void makingAndUnmakingAdmins() throws Exception {
        User a = user(), b = user(), out = user();
        UUID chat = group(a, "g", false, b);
        String bm = CHATS + "/" + chat + "/members/" + b.id();
        patchAs(a, bm, "{\"role\":\"admin\"}").andExpect(status().isOk());
        patchAs(a, bm, "{\"role\":\"admin\"}").andExpect(status().isOk());
        assertThat(roleOf(chat, b)).isEqualTo("admin");
        assertThat(seqs(a, chat)).containsExactly(1L, 2L);
        JsonNode e = event(last(a, chat));
        assertThat(e.get("event").asString()).isEqualTo("made_admin");
        assertThat(e.get("user_id").asString()).isEqualTo(b.id().toString());
        // b can now manage, and may demote a, but the group never ends up with none.
        patchAs(b, CHATS + "/" + chat + "/members/" + a.id(), "{\"role\":\"member\"}").andExpect(status().isOk());
        assertThat(event(last(a, chat)).get("event").asString()).isEqualTo("admin_removed");
        patchAs(b, bm, "{\"role\":\"member\"}").andExpect(status().isConflict());
        assertThat(roleOf(chat, b)).isEqualTo("admin");
        patchAs(b, bm, "{\"role\":\"owner\"}").andExpect(status().isBadRequest());
        patchAs(b, bm, "{}").andExpect(status().isBadRequest());
        patchAs(b, CHATS + "/" + chat + "/members/" + out.id(), "{\"role\":\"admin\"}").andExpect(status().isNotFound());
        patchAs(out, bm, "{\"role\":\"member\"}").andExpect(status().isNotFound());
        // A removed person cannot be made admin.
        deleteAs(b, CHATS + "/" + chat + "/members/" + a.id()).andExpect(status().isNoContent());
        patchAs(b, CHATS + "/" + chat + "/members/" + a.id(), "{\"role\":\"admin\"}").andExpect(status().isNotFound());
    }

    // ---- coming back ----

    @Test
    void someoneWhoComesBackSeesWhatTheyCouldBeforeAndTheMeanwhileOnlyIfHistoryIsOpen() throws Exception {
        for (boolean open : new boolean[] {false, true}) {
            User a = user(), b = user();
            UUID chat = group(a, "g", open, b);
            send(a, chat, "before").andExpect(status().isCreated());
            deleteAs(a, CHATS + "/" + chat + "/members/" + b.id()).andExpect(status().isNoContent());
            send(a, chat, "meanwhile").andExpect(status().isCreated());
            add(a, chat, b);
            send(a, chat, "after").andExpect(status().isCreated());
            assertThat(roleOf(chat, b)).isEqualTo("member");
            List<String> seen = texts(b, chat);
            if (open) {
                assertThat(seen).containsExactly("before", "meanwhile", "after");
            } else {
                // One window cannot be "before and after but not meanwhile": the narrower one is used.
                assertThat(seen).containsExactly("after");
            }
            assertThat(listItem(b, chat).get("left_at_seq").isNull()).isTrue();
            send(b, chat, "i am back").andExpect(status().isCreated());
        }
    }

    // ---- system messages ----

    @Test
    void nobodyCanSendEditOrForgeASystemMessage() throws Exception {
        User a = user(), b = user();
        UUID chat = group(a, "g", false, b);
        String forged = "{\"event\":\"removed\",\"user_id\":\"" + a.id() + "\"}";
        var r = postAs(b, CHATS + "/" + chat + "/messages", json(Map.of("client_id", UUID.randomUUID(), "content", forged, "kind", "system", "seq", 99)));
        r.andExpect(status().isCreated());
        assertThat(body(r).get("kind").asString()).isEqualTo("text");
        assertThat(body(r).get("seq").asLong()).isEqualTo(2);
        assertThat(roleOf(chat, a)).isEqualTo("admin");
    }

    // ---- live updates ----

    @Test
    void theRemovedPersonIsToldAboutTheirRemovalAndNothingAfterIt() throws Exception {
        User a = user(), b = user(), c = user();
        UUID chat = group(a, "g", false, b, c);
        messageEvents.clear();
        chatEvents.clear();
        deleteAs(a, CHATS + "/" + chat + "/members/" + b.id()).andExpect(status().isNoContent());
        send(a, chat, "after").andExpect(status().isCreated());
        patchAs(a, CHATS + "/" + chat, "{\"name\":\"n2\"}").andExpect(status().isOk());
        List<MessageCreated> mine = messageEvents.stream().filter(e -> e.message().conversationId().equals(chat)).toList();
        assertThat(mine).hasSize(3);
        assertThat(mine.get(0).message().kind()).isEqualTo("system");
        assertThat(mine.get(0).memberIds()).containsExactlyInAnyOrder(a.id(), b.id(), c.id());
        assertThat(mine.get(1).memberIds()).containsExactlyInAnyOrder(a.id(), c.id());
        assertThat(mine.get(2).memberIds()).containsExactlyInAnyOrder(a.id(), c.id());
        List<ChatChanged> chats = chatEvents.stream().filter(e -> e.updates().values().stream().anyMatch(u -> u.conversationId().equals(chat))).toList();
        assertThat(chats).hasSize(2);
        ChatChanged removal = chats.get(0);
        assertThat(removal.updates().keySet()).containsExactlyInAnyOrder(a.id(), b.id(), c.id());
        assertThat(removal.updates().get(b.id()).reason()).isEqualTo("removed");
        assertThat(removal.updates().get(b.id()).leftAtSeq()).isEqualTo(2L);
        assertThat(removal.updates().get(c.id()).leftAtSeq()).isNull();
        assertThat(removal.updates().get(c.id()).name()).isEqualTo("g");
        assertThat(chats.get(1).updates().keySet()).containsExactlyInAnyOrder(a.id(), c.id());
        assertThat(chats.get(1).updates().get(a.id()).reason()).isEqualTo("renamed");
        assertThat(chats.get(1).updates().get(a.id()).name()).isEqualTo("n2");
    }

    @Test
    void anAddedPersonIsToldTheirChatExists() throws Exception {
        User a = user(), b = user();
        UUID chat = group(a, "g", false);
        chatEvents.clear();
        add(a, chat, b);
        ChatChanged e = chatEvents.stream().filter(x -> x.updates().containsKey(b.id())).findFirst().orElseThrow();
        assertThat(e.updates().keySet()).containsExactlyInAnyOrder(a.id(), b.id());
        assertThat(e.updates().get(b.id()).reason()).isEqualTo("added");
        assertThat(e.updates().get(b.id()).type()).isEqualTo("group");
    }

    @Test
    void overOneHundredMembersEveryoneFetchesAndOnlyTheAffectedAreToldDirectly() throws Exception {
        User a = user(), b = user();
        UUID chat = group(a, "big", false, b);
        UUID tag = UUID.randomUUID();
        try {
            bulkMembers(chat, GroupService.FANOUT_MAX, tag);
            messageEvents.clear();
            chatEvents.clear();
            send(a, chat, "hello all").andExpect(status().isCreated());
            assertThat(messageEvents.stream().filter(e -> e.message().conversationId().equals(chat)).toList())
                    .allSatisfy(e -> assertThat(e.memberIds()).isEmpty());
            deleteAs(a, CHATS + "/" + chat + "/members/" + b.id()).andExpect(status().isNoContent());
            patchAs(a, CHATS + "/" + chat, "{\"name\":\"big2\"}").andExpect(status().isOk());
            assertThat(chatEvents).hasSize(2);
            assertThat(chatEvents.get(0).updates().keySet()).containsExactlyInAnyOrder(a.id(), b.id());
            assertThat(chatEvents.get(1).updates().keySet()).containsExactly(a.id());
            // Reading still works for everyone.
            assertThat(texts(a, chat)).containsExactly("hello all");
        } finally {
            LocalSupabase.exec("delete from auth.users where email like ?", "bulk-" + tag + "-%");
        }
    }

    // ---- races ----

    @Test
    void removingSomeoneWhileTheySendNeverLetsTheirLaterMessagesBeReadOrAnnounced() throws Exception {
        var pool = Executors.newFixedThreadPool(4);
        try {
            for (int round = 0; round < 4; round++) {
                User a = user(), b = user(), c = user();
                UUID chat = group(a, "g", false, b, c);
                messageEvents.clear();
                final int delay = round;
                CountDownLatch go = new CountDownLatch(1);
                Callable<List<Integer>> sendAsB = () -> {
                    go.await();
                    List<Integer> codes = new ArrayList<>();
                    for (int i = 0; i < 25; i++) codes.add(send(b, chat, "b" + i).andReturn().getResponse().getStatus());
                    return codes;
                };
                Callable<Integer> sendAsC = () -> {
                    go.await();
                    for (int i = 0; i < 25; i++) send(c, chat, "c" + i).andExpect(status().isCreated());
                    return 0;
                };
                Callable<Integer> remove = () -> {
                    go.await();
                    Thread.sleep(15L * delay);
                    return deleteAs(a, CHATS + "/" + chat + "/members/" + b.id()).andReturn().getResponse().getStatus();
                };
                Future<List<Integer>> fb = pool.submit(sendAsB);
                Future<Integer> fc = pool.submit(sendAsC), fr = pool.submit(remove);
                go.countDown();
                assertThat(fr.get()).isEqualTo(204);
                fc.get();
                assertThat(fb.get()).isSubsetOf(201, 403);
                long left = LocalSupabase.count("select left_at_seq from public.conversation_members where conversation_id = ? and user_id = ?", chat, b.id());
                // Nothing b wrote lies beyond the removal, and b reads nothing beyond it.
                assertThat(LocalSupabase.count("select count(*) from public.messages where conversation_id = ? and sender_id = ? and seq > ?", chat, b.id(), left)).isZero();
                List<Long> seen = seqs(b, chat);
                assertThat(seen.get(seen.size() - 1)).isEqualTo(left);
                // Every announcement after the removal went to c and a only, and the removal itself reached b.
                for (MessageCreated e : messageEvents) {
                    if (!e.message().conversationId().equals(chat)) continue;
                    if (e.message().seq() > left) {
                        assertThat(e.memberIds()).doesNotContain(b.id()).contains(a.id(), c.id());
                    } else if (e.message().seq() == left) {
                        assertThat(e.memberIds()).contains(b.id());
                    }
                }
                // Sequence numbers have no holes or repeats.
                assertThat(LocalSupabase.count("select case when count(distinct seq) = max(seq) and max(seq) = (select last_seq from public.conversations where id = ?) then 1 else 0 end from public.messages where conversation_id = ?", chat, chat)).isEqualTo(1);
            }
        } finally {
            pool.shutdown();
        }
    }

    @Test
    void twoAdminsRemovingEachOtherLeaveExactlyOneAdmin() throws Exception {
        var pool = Executors.newFixedThreadPool(2);
        try {
            for (int round = 0; round < 6; round++) {
                User a = user(), b = user();
                UUID chat = group(a, "g", false, b);
                patchAs(a, CHATS + "/" + chat + "/members/" + b.id(), "{\"role\":\"admin\"}").andExpect(status().isOk());
                CountDownLatch go = new CountDownLatch(1);
                Future<Integer> f1 = pool.submit(() -> {
                    go.await();
                    return deleteAs(a, CHATS + "/" + chat + "/members/" + b.id()).andReturn().getResponse().getStatus();
                });
                Future<Integer> f2 = pool.submit(() -> {
                    go.await();
                    return deleteAs(b, CHATS + "/" + chat + "/members/" + a.id()).andReturn().getResponse().getStatus();
                });
                go.countDown();
                assertThat(List.of(f1.get(), f2.get())).containsExactlyInAnyOrder(204, 403);
                assertThat(LocalSupabase.count("select count(*) from public.conversation_members where conversation_id = ? and left_at_seq is null and role = 'admin'", chat)).isEqualTo(1);
            }
        } finally {
            pool.shutdown();
        }
    }

    @Test
    void twoAdminsLeavingAtOnceHandTheGroupToAMember() throws Exception {
        var pool = Executors.newFixedThreadPool(2);
        try {
            for (int round = 0; round < 6; round++) {
                User a = user(), b = user(), c = user();
                UUID chat = group(a, "g", false, b, c);
                patchAs(a, CHATS + "/" + chat + "/members/" + b.id(), "{\"role\":\"admin\"}").andExpect(status().isOk());
                CountDownLatch go = new CountDownLatch(1);
                Future<Integer> f1 = pool.submit(() -> {
                    go.await();
                    return deleteAs(a, CHATS + "/" + chat + "/members/" + a.id()).andReturn().getResponse().getStatus();
                });
                Future<Integer> f2 = pool.submit(() -> {
                    go.await();
                    return deleteAs(b, CHATS + "/" + chat + "/members/" + b.id()).andReturn().getResponse().getStatus();
                });
                go.countDown();
                assertThat(List.of(f1.get(), f2.get())).containsExactly(204, 204);
                assertThat(roleOf(chat, c)).isEqualTo("admin");
                assertThat(LocalSupabase.count("select count(*) from public.conversation_members where conversation_id = ? and left_at_seq is null", chat)).isEqualTo(1);
            }
        } finally {
            pool.shutdown();
        }
    }

    @Test
    void addingTheSamePersonFromTwoAdminsAtOnceAddsThemOnce() throws Exception {
        var pool = Executors.newFixedThreadPool(4);
        try {
            for (int round = 0; round < 4; round++) {
                User a = user(), b = user(), c = user();
                UUID chat = group(a, "g", false, b);
                patchAs(a, CHATS + "/" + chat + "/members/" + b.id(), "{\"role\":\"admin\"}").andExpect(status().isOk());
                CountDownLatch go = new CountDownLatch(1);
                List<Future<Integer>> fs = new ArrayList<>();
                for (User admin : new User[] {a, b, a, b}) {
                    fs.add(pool.submit(() -> {
                        go.await();
                        return postAs(admin, CHATS + "/" + chat + "/members", json(Map.of("user_ids", List.of(c.id())))).andReturn().getResponse().getStatus();
                    }));
                }
                go.countDown();
                for (Future<Integer> f : fs) assertThat(f.get()).isEqualTo(200);
                assertThat(LocalSupabase.count("select count(*) from public.conversation_members where conversation_id = ? and user_id = ?", chat, c.id())).isEqualTo(1);
                assertThat(LocalSupabase.count("select count(*) from public.messages where conversation_id = ? and kind = 'system' and content like '%\"added\"%'", chat)).isEqualTo(1);
            }
        } finally {
            pool.shutdown();
        }
    }

    @Test
    void removedAndReAddedAtOnceNeverLeavesAHalfState() throws Exception {
        var pool = Executors.newFixedThreadPool(2);
        try {
            User a = user(), b = user();
            UUID chat = group(a, "g", true, b);
            for (int round = 0; round < 6; round++) {
                CountDownLatch go = new CountDownLatch(1);
                Future<Integer> f1 = pool.submit(() -> {
                    go.await();
                    return deleteAs(a, CHATS + "/" + chat + "/members/" + b.id()).andReturn().getResponse().getStatus();
                });
                Future<Integer> f2 = pool.submit(() -> {
                    go.await();
                    return postAs(a, CHATS + "/" + chat + "/members", json(Map.of("user_ids", List.of(b.id())))).andReturn().getResponse().getStatus();
                });
                go.countDown();
                f1.get();
                f2.get();
                Set<Long> s = Set.copyOf(seqs(a, chat));
                assertThat(s).hasSize((int) lastSeq(chat));
            }
        } finally {
            pool.shutdown();
        }
    }
}
