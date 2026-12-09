package com.chatapp.chat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.folder.Organized;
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

/** Folders and archive (A12, A13): who may see or touch what, ordering, limits, the chat list filters, live events. Privacy first. */
@Import(FolderTests.Listener.class)
class FolderTests extends ChatTestBase {

    static final List<Organized> events = new CopyOnWriteArrayList<>();

    @TestConfiguration
    static class Listener {
        @EventListener
        void on(Organized e) {
            events.add(e);
        }
    }

    static final String FOLDERS = "/api/v1/folders", CHATS = "/api/v1/conversations";

    ResultActions putAs(User u, String path) throws Exception {
        return mvc.perform(put(path).header("Authorization", "Bearer " + u.token()));
    }

    UUID folder(User u, String name) throws Exception {
        return UUID.fromString(body(postAs(u, FOLDERS, json(Map.of("name", name))).andExpect(status().isCreated())).get("id").asString());
    }

    List<String> ownNames(User u) throws Exception {
        List<String> names = new ArrayList<>();
        for (JsonNode f : body(getAs(u, FOLDERS).andExpect(status().isOk())).get("folders")) {
            if ("own".equals(f.get("kind").asString())) names.add(f.get("name").asString());
        }
        return names;
    }

    List<UUID> listIds(User u, String query) throws Exception {
        List<UUID> ids = new ArrayList<>();
        for (JsonNode c : body(getAs(u, CHATS + query).andExpect(status().isOk()))) ids.add(UUID.fromString(c.get("id").asString()));
        return ids;
    }

    long items(UUID folder) {
        return LocalSupabase.count("select count(*) from public.chat_folder_items where folder_id = ?", folder);
    }

    // ---- privacy: tests first ----

    @Test
    void nobodyElseSeesChangesOrDeletesMyFolder() throws Exception {
        User a = user(), b = user();
        UUID f = folder(a, "Friends");
        assertThat(ownNames(b)).isEmpty();
        patchAs(b, FOLDERS + "/" + f, json(Map.of("name", "Hacked"))).andExpect(status().isNotFound());
        patchAs(b, FOLDERS + "/" + f, json(Map.of("position", 0))).andExpect(status().isNotFound());
        deleteAs(b, FOLDERS + "/" + f).andExpect(status().isNotFound());
        assertThat(ownNames(a)).containsExactly("Friends");
    }

    @Test
    void nobodyElseCanPutAChatIntoMyFolderEvenOneTheyShare() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID f = folder(a, "Friends");
        putAs(b, FOLDERS + "/" + f + "/conversations/" + chat).andExpect(status().isNotFound());
        assertThat(items(f)).isZero();
        putAs(a, FOLDERS + "/" + f + "/conversations/" + chat).andExpect(status().isNoContent());
        deleteAs(b, FOLDERS + "/" + f + "/conversations/" + chat).andExpect(status().isNotFound());
        assertThat(items(f)).isEqualTo(1);
    }

    @Test
    void aChatIsOnlyPutInAFolderByAMember() throws Exception {
        User a = user(), b = user(), outsider = user();
        UUID chat = startChat(a, b);
        UUID f = folder(outsider, "Mine");
        putAs(outsider, FOLDERS + "/" + f + "/conversations/" + chat).andExpect(status().isNotFound());
        putAs(outsider, FOLDERS + "/" + f + "/conversations/" + UUID.randomUUID()).andExpect(status().isNotFound());
        assertThat(items(f)).isZero();
    }

    @Test
    void someoneElsesFolderCannotBeUsedAsAListFilter() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID f = folder(a, "Friends");
        putAs(a, FOLDERS + "/" + f + "/conversations/" + chat).andExpect(status().isNoContent());
        getAs(b, CHATS + "?folder=" + f).andExpect(status().isNotFound());
        getAs(b, CHATS + "?folder=" + UUID.randomUUID()).andExpect(status().isNotFound());
        // the other person's chat list shows no trace of my folder
        assertThat(body(getAs(b, CHATS)).get(0).get("folder_ids")).isEmpty();
    }

    @Test
    void archivingHidesTheChatForMeOnly() throws Exception {
        User a = user(), b = user(), outsider = user();
        UUID chat = startChat(a, b);
        putAs(a, CHATS + "/" + chat + "/archive").andExpect(status().isNoContent());
        assertThat(listIds(a, "")).doesNotContain(chat);
        assertThat(listIds(b, "")).contains(chat);
        assertThat(listIds(a, "?archived=true")).containsExactly(chat);
        assertThat(listIds(b, "?archived=true")).isEmpty();
        putAs(outsider, CHATS + "/" + chat + "/archive").andExpect(status().isNotFound());
        deleteAs(outsider, CHATS + "/" + chat + "/archive").andExpect(status().isNotFound());
        assertThat(LocalSupabase.count("select count(*) from public.conversation_members where conversation_id = ? and archived_at is not null", chat)).isEqualTo(1);
    }

    @Test
    void callsNeedALogin() throws Exception {
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get(FOLDERS)).andExpect(status().isUnauthorized());
        mvc.perform(put(CHATS + "/" + UUID.randomUUID() + "/archive")).andExpect(status().isUnauthorized());
    }

    // ---- folders ----

    @Test
    void listStartsWithTheThreeSuggestionsThenMyOwnInOrder() throws Exception {
        User a = user();
        folder(a, "One");
        folder(a, "Two");
        JsonNode all = body(getAs(a, FOLDERS).andExpect(status().isOk()));
        List<String> ids = new ArrayList<>();
        all.get("folders").forEach(f -> ids.add(f.get("id").asString()));
        assertThat(ids.subList(0, 3)).containsExactly("unread", "groups", "repos");
        assertThat(all.get("folders").get(0).get("kind").asString()).isEqualTo("suggested");
        assertThat(all.get("folders").get(3).get("name").asString()).isEqualTo("One");
        assertThat(all.get("folders").get(3).get("position").asInt()).isZero();
        assertThat(all.get("folders").get(4).get("position").asInt()).isEqualTo(1);
        assertThat(all.get("archived_count").asInt()).isZero();
    }

    @Test
    void createChecksTheName() throws Exception {
        User a = user();
        postAs(a, FOLDERS, json(Map.of("name", "x".repeat(30)))).andExpect(status().isCreated());
        postAs(a, FOLDERS, json(Map.of("name", "x".repeat(31)))).andExpect(status().isBadRequest());
        postAs(a, FOLDERS, json(Map.of("name", "   "))).andExpect(status().isBadRequest());
        postAs(a, FOLDERS, json(Map.of("name", "bad\u0000"))).andExpect(status().isBadRequest());
        postAs(a, FOLDERS, "{}").andExpect(status().isBadRequest());
        patchAs(a, FOLDERS + "/" + folder(a, "ok"), json(Map.of("name", "y".repeat(31)))).andExpect(status().isBadRequest());
        // 30 emoji are 30 characters
        postAs(a, FOLDERS, json(Map.of("name", "😀".repeat(30)))).andExpect(status().isCreated());
    }

    @Test
    void atMostTwentyFoldersPerPerson() throws Exception {
        User a = user(), b = user();
        for (int i = 0; i < 20; i++) folder(a, "f" + i);
        postAs(a, FOLDERS, json(Map.of("name", "one too many"))).andExpect(status().isConflict());
        assertThat(ownNames(a)).hasSize(20);
        folder(b, "mine is separate");
        // deleting one makes room
        UUID first = UUID.fromString(body(getAs(a, FOLDERS)).get("folders").get(3).get("id").asString());
        deleteAs(a, FOLDERS + "/" + first).andExpect(status().isNoContent());
        folder(a, "fits now");
    }

    @Test
    void renameAndReorderKeepPositionsWithoutGaps() throws Exception {
        User a = user();
        UUID one = folder(a, "One"), two = folder(a, "Two"), three = folder(a, "Three");
        patchAs(a, FOLDERS + "/" + three, json(Map.of("position", 0))).andExpect(status().isOk());
        assertThat(ownNames(a)).containsExactly("Three", "One", "Two");
        patchAs(a, FOLDERS + "/" + three, json(Map.of("name", "3rd", "position", 99))).andExpect(status().isOk()); // past the end = last
        assertThat(ownNames(a)).containsExactly("One", "Two", "3rd");
        patchAs(a, FOLDERS + "/" + one, json(Map.of("position", -1))).andExpect(status().isBadRequest());
        patchAs(a, FOLDERS + "/" + one, "{}").andExpect(status().isBadRequest());
        deleteAs(a, FOLDERS + "/" + one).andExpect(status().isNoContent());
        assertThat(LocalSupabase.count("select max(position) from public.chat_folders where user_id = ?", a.id())).isEqualTo(1);
        assertThat(ownNames(a)).containsExactly("Two", "3rd");
        deleteAs(a, FOLDERS + "/" + one).andExpect(status().isNotFound());
    }

    @Test
    void twoDevicesReorderingAtOnceLeaveOneConsistentOrder() throws Exception {
        User a = user();
        List<UUID> ids = new ArrayList<>();
        for (int i = 0; i < 8; i++) ids.add(folder(a, "f" + i));
        var pool = Executors.newFixedThreadPool(8);
        List<Future<?>> done = new ArrayList<>();
        for (int i = 0; i < 8; i++) {
            UUID id = ids.get(i);
            int target = (i * 3) % 8;
            done.add(pool.submit(() -> patchAs(a, FOLDERS + "/" + id, json(Map.of("position", target))).andExpect(status().isOk())));
        }
        for (Future<?> f : done) f.get();
        pool.shutdown();
        List<Long> positions = new ArrayList<>();
        try (var c = LocalSupabase.db(); var st = c.createStatement(); var rs = st.executeQuery(
                "select position from public.chat_folders where user_id = '" + a.id() + "' order by position")) {
            while (rs.next()) positions.add(rs.getLong(1));
        }
        assertThat(positions).containsExactly(0L, 1L, 2L, 3L, 4L, 5L, 6L, 7L);
    }

    @Test
    void aChatCanBeInSeveralFoldersAndDeletingAFolderKeepsTheChat() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID f1 = folder(a, "F1"), f2 = folder(a, "F2");
        putAs(a, FOLDERS + "/" + f1 + "/conversations/" + chat).andExpect(status().isNoContent());
        putAs(a, FOLDERS + "/" + f2 + "/conversations/" + chat).andExpect(status().isNoContent());
        putAs(a, FOLDERS + "/" + f2 + "/conversations/" + chat).andExpect(status().isNoContent()); // again: same
        assertThat(items(f2)).isEqualTo(1);
        JsonNode row = body(getAs(a, CHATS)).get(0);
        assertThat(row.get("folder_ids")).hasSize(2);
        assertThat(row.get("folder_ids").get(0).asString()).isEqualTo(f1.toString()); // in folder order
        assertThat(listIds(a, "?folder=" + f1)).containsExactly(chat);
        assertThat(listIds(a, "?folder=" + f2)).containsExactly(chat);
        deleteAs(a, FOLDERS + "/" + f1 + "/conversations/" + chat).andExpect(status().isNoContent());
        deleteAs(a, FOLDERS + "/" + f1 + "/conversations/" + chat).andExpect(status().isNoContent()); // not in it: same
        assertThat(listIds(a, "?folder=" + f1)).isEmpty();
        deleteAs(a, FOLDERS + "/" + f2).andExpect(status().isNoContent());
        assertThat(listIds(a, "")).containsExactly(chat);
        assertThat(messageCount(chat)).isZero();
        assertThat(LocalSupabase.count("select count(*) from public.conversations where id = ?", chat)).isEqualTo(1);
        assertThat(items(f2)).isZero();
        assertThat(listIds(b, "")).containsExactly(chat); // b is untouched
    }

    @Test
    void whoLeavesAGroupKeepsItInTheirFoldersAndCanStillArrangeIt() throws Exception {
        User admin = user(), leaver = user();
        UUID chat = UUID.fromString(body(postAs(admin, CHATS, json(Map.of("type", "group", "name", "G", "user_ids", List.of(leaver.id())))).andExpect(status().isCreated())).get("id").asString());
        UUID f = folder(leaver, "Old");
        putAs(leaver, FOLDERS + "/" + f + "/conversations/" + chat).andExpect(status().isNoContent());
        deleteAs(leaver, CHATS + "/" + chat + "/members/" + leaver.id()).andExpect(status().isNoContent());
        assertThat(items(f)).isEqualTo(1);
        JsonNode row = body(getAs(leaver, "/api/v1/conversations?folder=" + f)).get(0);
        assertThat(row.get("id").asString()).isEqualTo(chat.toString());
        assertThat(row.get("left_at_seq").isNull()).isFalse();
        // folders are the person's own: they may still take it out, and archive it
        putAs(leaver, CHATS + "/" + chat + "/archive").andExpect(status().isNoContent());
        deleteAs(leaver, FOLDERS + "/" + f + "/conversations/" + chat).andExpect(status().isNoContent());
        assertThat(items(f)).isZero();
    }

    // ---- suggested folders are filters ----

    @Test
    void suggestedFoldersAreFiltersOverTheNormalList() throws Exception {
        User a = user(), b = user(), c = user();
        UUID direct = startChat(a, b), direct2 = startChat(a, c);
        UUID group = UUID.fromString(body(postAs(a, CHATS, json(Map.of("type", "group", "name", "G", "user_ids", List.of(b.id())))).andExpect(status().isCreated())).get("id").asString());
        send(b, direct, "hello").andExpect(status().isCreated());
        assertThat(listIds(a, "?folder=unread")).containsExactly(direct);
        assertThat(listIds(a, "?folder=groups")).containsExactly(group);
        assertThat(listIds(a, "?folder=repos")).isEmpty();
        // archived chats are out of every filter except archived=true
        putAs(a, CHATS + "/" + direct + "/archive").andExpect(status().isNoContent());
        assertThat(listIds(a, "?folder=unread")).isEmpty();
        assertThat(listIds(a, "")).containsExactlyInAnyOrder(group, direct2);
        getAs(a, CHATS + "?folder=nonsense").andExpect(status().isBadRequest());
        getAs(a, CHATS + "?archived=maybe").andExpect(status().isBadRequest());
        getAs(a, CHATS + "?archived=true&folder=groups").andExpect(status().isBadRequest());
        assertThat(listIds(a, "?archived=false")).containsExactlyInAnyOrder(group, direct2);
        // the stored ids cannot clash with a suggestion: "unread" is not a uuid
        assertThat(ownNames(a)).isEmpty();
    }

    // ---- archive ----

    @Test
    void archiveStaysWhenNewMessagesArriveAndCanBeUndoneAnyTime() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        putAs(a, CHATS + "/" + chat + "/archive").andExpect(status().isNoContent());
        long first = LocalSupabase.count("select extract(epoch from archived_at)::bigint from public.conversation_members where conversation_id = ? and user_id = ?", chat, a.id());
        send(b, chat, "ping").andExpect(status().isCreated());
        send(a, chat, "my own reply").andExpect(status().isCreated()); // writing does not unarchive either
        assertThat(listIds(a, "")).doesNotContain(chat);
        JsonNode row = body(getAs(a, CHATS + "?archived=true")).get(0);
        assertThat(row.get("archived_at").isNull()).isFalse();
        assertThat(row.get("unread_count").asLong()).isEqualTo(1);
        assertThat(body(getAs(a, FOLDERS)).get("archived_count").asInt()).isEqualTo(1);
        putAs(a, CHATS + "/" + chat + "/archive").andExpect(status().isNoContent()); // again: still archived, time kept
        assertThat(LocalSupabase.count("select extract(epoch from archived_at)::bigint from public.conversation_members where conversation_id = ? and user_id = ?", chat, a.id())).isEqualTo(first);
        deleteAs(a, CHATS + "/" + chat + "/archive").andExpect(status().isNoContent());
        deleteAs(a, CHATS + "/" + chat + "/archive").andExpect(status().isNoContent());
        assertThat(listIds(a, "")).contains(chat);
        assertThat(body(getAs(a, CHATS)).get(0).get("archived_at").isNull()).isTrue();
        assertThat(body(getAs(a, FOLDERS)).get("archived_count").asInt()).isZero();
    }

    @Test
    void theChatListOnlyGainedFields() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        JsonNode row = body(getAs(a, CHATS)).get(0);
        List<String> names = new ArrayList<>();
        row.propertyNames().forEach(names::add);
        assertThat(names).contains("id", "type", "created_at", "other_user", "last_message", "unread_count", "name", "left_at_seq", "archived_at", "folder_ids");
        assertThat(row.get("id").asString()).isEqualTo(chat.toString());
    }

    // ---- live events on the person's own channel ----

    @Test
    void changesAreAnnouncedToThePersonOnlyAndNoOpsAreSilent() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        events.clear();
        UUID f = folder(a, "Live");
        putAs(a, FOLDERS + "/" + f + "/conversations/" + chat).andExpect(status().isNoContent());
        putAs(a, FOLDERS + "/" + f + "/conversations/" + chat).andExpect(status().isNoContent()); // no-op
        patchAs(a, FOLDERS + "/" + f, json(Map.of("name", "Live"))).andExpect(status().isOk()); // same name: no-op
        patchAs(a, FOLDERS + "/" + f, json(Map.of("name", "Renamed"))).andExpect(status().isOk());
        putAs(a, CHATS + "/" + chat + "/archive").andExpect(status().isNoContent());
        putAs(a, CHATS + "/" + chat + "/archive").andExpect(status().isNoContent()); // no-op
        deleteAs(a, CHATS + "/" + chat + "/archive").andExpect(status().isNoContent());
        deleteAs(a, FOLDERS + "/" + f).andExpect(status().isNoContent());
        putAs(b, CHATS + "/" + chat + "/archive").andExpect(status().isNoContent());
        assertThat(events).extracting(Organized::event).containsExactly(
                "folder.updated", "folder.chat_updated", "folder.updated", "archive.updated", "archive.updated", "folder.updated", "archive.updated");
        assertThat(events).extracting(Organized::userId).containsExactly(a.id(), a.id(), a.id(), a.id(), a.id(), a.id(), b.id());
        Organized created = events.get(0);
        assertThat(created.payload().get("reason")).isEqualTo("created");
        assertThat(((List<?>) created.payload().get("folders"))).hasSize(1);
        assertThat(events.get(1).payload()).containsEntry("folder_id", f).containsEntry("conversation_id", chat).containsEntry("in_folder", true);
        assertThat(events.get(3).payload()).containsEntry("conversation_id", chat);
        assertThat(events.get(3).payload().get("archived_at")).isNotNull();
        assertThat(events.get(4).payload().get("archived_at")).isNull();
        assertThat(events.get(5).payload().get("reason")).isEqualTo("deleted");
    }
}
