package com.chatapp.chat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.sandbox.Wall;
import com.chatapp.support.LocalSupabase;
import com.chatapp.support.Sandboxes;
import com.chatapp.support.SupabaseTestUsers.User;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.server.ResponseStatusException;

/**
 * The wall between demo sandboxes and everyone else. Two real people (r1, r2) and two sandboxes (s1: a1, b1; s2: a2).
 * Every place that finds or links people must refuse across the wall, in both directions, and answer 404 as if
 * the person did not exist.
 */
class WallTests extends ChatTestBase {

    static final String TAG = "wall" + UUID.randomUUID().toString().substring(0, 8);
    static User r1, r2, a1, b1, a2;
    static UUID s1, s2;

    @Autowired
    Wall wall;

    @BeforeAll
    static void people() throws Exception {
        s1 = Sandboxes.create();
        s2 = Sandboxes.create();
    }

    /** Fresh people for every test class run; created once. */
    private void ensurePeople() throws Exception {
        if (r1 != null) {
            return;
        }
        r1 = user();
        r2 = user();
        a1 = user();
        b1 = user();
        a2 = user();
        Sandboxes.join(s1, a1.id());
        Sandboxes.join(s1, b1.id());
        Sandboxes.join(s2, a2.id());
        int n = 0;
        for (User u : List.of(r1, r2, a1, b1, a2)) {
            LocalSupabase.exec("update public.profiles set display_name = ? where id = ?", TAG + " " + (n++), u.id());
        }
    }

    @AfterAll
    static void remove() {
        users.deleteAll();
        Sandboxes.deleteAll();
    }

    List<UUID> found(User who) throws Exception {
        var r = getAs(who, "/api/v1/users?q=" + TAG).andExpect(status().isOk());
        List<UUID> ids = new ArrayList<>();
        body(r).forEach(n -> ids.add(UUID.fromString(n.get("id").asString())));
        return ids;
    }

    @Test
    void searchShowsOnlyThePeopleOnTheSameSideOfTheWall() throws Exception {
        ensurePeople();
        assertThat(found(r1)).containsExactly(r2.id());
        assertThat(found(r2)).containsExactly(r1.id());
        assertThat(found(a1)).containsExactly(b1.id());
        assertThat(found(b1)).containsExactly(a1.id());
        assertThat(found(a2)).isEmpty();
        // An empty search (the first-screen suggestions) and an exact username never cross either.
        for (User outsider : List.of(r1, a2)) {
            var all = getAs(outsider, "/api/v1/users").andExpect(status().isOk());
            body(all).forEach(n -> assertThat(n.get("id").asString()).isNotIn(a1.id().toString(), b1.id().toString()));
        }
    }

    @Test
    void startingAChatAcrossTheWallIsRefusedBothWaysAndLooksLikeNoSuchUser() throws Exception {
        ensurePeople();
        for (User[] pair : new User[][] {{r1, a1}, {a1, r1}, {a1, a2}, {a2, a1}, {b1, a2}, {a2, r2}, {r2, a2}}) {
            postAs(pair[0], "/api/v1/conversations", json(Map.of("type", "direct", "user_id", pair[1].id())))
                    .andExpect(status().isNotFound());
        }
        postAs(r1, "/api/v1/conversations", json(Map.of("type", "direct", "user_id", UUID.randomUUID()))).andExpect(status().isNotFound());
        for (User[] pair : new User[][] {{r1, a1}, {a1, a2}, {b1, a2}, {a2, r2}}) {
            assertThat(LocalSupabase.count("select count(*) from public.conversation_members x join public.conversation_members y "
                    + "on y.conversation_id = x.conversation_id and y.user_id = ? where x.user_id = ?", pair[0].id(), pair[1].id())).isZero();
        }
        // Same side still works: two real people, and the two of one sandbox.
        startChat(r1, r2);
        startChat(a1, b1);
        startChat(b1, a1);
    }

    @Test
    void everyonesChatListOnlyHasTheirOwnSide() throws Exception {
        ensurePeople();
        startChat(a1, b1);
        var mine = body(getAs(a1, "/api/v1/conversations").andExpect(status().isOk()));
        mine.forEach(c -> assertThat(c.get("other_user").get("id").asString()).isEqualTo(b1.id().toString()));
        assertThat(body(getAs(a2, "/api/v1/conversations").andExpect(status().isOk()))).isEmpty();
    }

    @Test
    void theRuleItselfForGroupsAndPlainChecks() throws Exception {
        ensurePeople();
        assertThat(wall.allows(r1.id(), r2.id())).isTrue();
        assertThat(wall.allows(a1.id(), b1.id())).isTrue();
        assertThat(wall.allows(r1.id(), a1.id())).isFalse();
        assertThat(wall.allows(a1.id(), r1.id())).isFalse();
        assertThat(wall.allows(a1.id(), a2.id())).isFalse();
        assertThat(wall.allows(r1.id(), UUID.randomUUID())).isFalse(); // nobody there
        assertThat(wall.allows(UUID.randomUUID(), r1.id())).isFalse();
        wall.requireAll(r1.id(), List.of(r2.id()));
        wall.requireAll(a1.id(), List.of(b1.id()));
        wall.requireAll(r1.id(), List.of());
        for (List<UUID> ids : List.of(List.of(r2.id(), a1.id()), List.of(a1.id()), List.of(a2.id(), b1.id()), List.of(UUID.randomUUID()))) {
            assertThatThrownBy(() -> wall.requireAll(r1.id(), ids)).isInstanceOf(ResponseStatusException.class)
                    .extracting(e -> ((ResponseStatusException) e).getStatusCode().value()).isEqualTo(404);
        }
        assertThatThrownBy(() -> wall.requireAll(a1.id(), List.of(b1.id(), r2.id()))).isInstanceOf(ResponseStatusException.class);
        assertThat(wall.isSandbox(a1.id())).isTrue();
        assertThat(wall.isSandbox(r1.id())).isFalse();
        assertThat(wall.isSandbox(UUID.randomUUID())).isFalse();
    }

    @Test
    void sandboxAccountsCannotEditTheirProfileButRealPeopleCan() throws Exception {
        ensurePeople();
        for (User u : List.of(a1, a2)) {
            var r = mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch("/api/v1/me")
                    .header("Authorization", "Bearer " + u.token()).contentType("application/json").content("{\"display_name\":\"X\"}"));
            r.andExpect(status().isForbidden());
        }
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch("/api/v1/me")
                .header("Authorization", "Bearer " + r2.token()).contentType("application/json").content("{\"bio\":\"hi\"}"))
                .andExpect(status().isOk());
    }

    @Test
    void groupsCannotBeMadeOrGrownAcrossTheWall() throws Exception {
        ensurePeople();
        long before = LocalSupabase.count("select count(*) from public.conversations where type = 'group' and created_by in (?, ?, ?)", r1.id(), a1.id(), a2.id());
        for (User[] pair : new User[][] {{r1, a1}, {a1, r1}, {a1, a2}, {a2, r2}}) {
            postAs(pair[0], "/api/v1/conversations", json(Map.of("type", "group", "name", "Mix", "user_ids", List.of(pair[1].id()))))
                    .andExpect(status().isNotFound());
        }
        // One person across the wall spoils the whole list, even beside a person on the right side.
        postAs(r1, "/api/v1/conversations", json(Map.of("type", "group", "name", "Mix", "user_ids", List.of(r2.id(), a1.id())))).andExpect(status().isNotFound());
        assertThat(LocalSupabase.count("select count(*) from public.conversations where type = 'group' and created_by in (?, ?, ?)", r1.id(), a1.id(), a2.id())).isEqualTo(before);

        // Same side works, and adding across the wall is refused both ways.
        for (User[] side : new User[][] {{r1, r2, a1}, {a1, b1, r1}, {a1, b1, a2}}) {
            var made = postAs(side[0], "/api/v1/conversations", json(Map.of("type", "group", "name", "Mine", "user_ids", List.of(side[1].id())))).andExpect(status().isCreated());
            String chat = body(made).get("id").asString();
            postAs(side[0], "/api/v1/conversations/" + chat + "/members", json(Map.of("user_ids", List.of(side[2].id())))).andExpect(status().isNotFound());
            assertThat(LocalSupabase.count("select count(*) from public.conversation_members where conversation_id = ?::uuid and user_id = ?", chat, side[2].id())).isZero();
        }
    }

    @Test
    void anotherPersonsCardIsOnlyForTheSameSide() throws Exception {
        ensurePeople();
        for (User[] pair : new User[][] {{r1, a1}, {a1, r1}, {a1, a2}, {a2, r2}, {r2, a2}}) {
            getAs(pair[0], "/api/v1/users/" + pair[1].id()).andExpect(status().isNotFound());
        }
        getAs(r1, "/api/v1/users/" + UUID.randomUUID()).andExpect(status().isNotFound());
        for (User[] pair : new User[][] {{r1, r2}, {a1, b1}, {a1, a1}}) {
            getAs(pair[0], "/api/v1/users/" + pair[1].id()).andExpect(status().isOk());
        }
    }

    /** Presence: even if a chat across the wall somehow existed (planted here as the owner), nobody may hear the other side's status. */
    @Test
    void presenceOfSomeoneAcrossTheWallCannotBeHeardEvenInASharedChat() throws Exception {
        ensurePeople();
        UUID chat = UUID.randomUUID();
        LocalSupabase.exec("insert into public.conversations (id, type, created_by) values (?, 'group', ?)", chat, r1.id());
        LocalSupabase.exec("insert into public.conversation_members (conversation_id, user_id) values (?, ?), (?, ?), (?, ?), (?, ?)",
                chat, r1.id(), chat, a1.id(), chat, r2.id(), chat, b1.id());
        assertThat(canHearPresence(r1, r2)).isTrue();
        assertThat(canHearPresence(a1, b1)).isTrue();
        assertThat(canHearPresence(r1, r1)).isTrue();
        assertThat(canHearPresence(r1, a1)).isFalse();
        assertThat(canHearPresence(a1, r1)).isFalse();
        assertThat(canHearPresence(a1, r2)).isFalse();
        assertThat(canHearPresence(r2, b1)).isFalse();
        LocalSupabase.exec("delete from public.conversations where id = ?", chat);
    }

    private boolean canHearPresence(User listener, User other) throws Exception {
        try (var c = LocalSupabase.db()) {
            c.setAutoCommit(false);
            try (var st = c.createStatement()) {
                st.execute("select set_config('request.jwt.claim.sub', '" + listener.id() + "', true)");
                try (var rs = st.executeQuery("select private.can_listen('presence:" + other.id() + "')")) {
                    rs.next();
                    boolean ok = rs.getBoolean(1);
                    c.rollback();
                    return ok;
                }
            }
        }
    }
}
