package com.chatapp.chat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.support.LocalSupabase;
import com.chatapp.support.SupabaseTestUsers.User;
import java.sql.Connection;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** S4-6: every change a consumer needs leaves an outbox_events row in the same transaction. No Kafka is configured here. */
class OutboxWriteTests extends ChatTestBase {

    static String types(UUID chat) {
        return LocalSupabase.query("select coalesce(string_agg(event_type, ',' order by id), '') from public.outbox_events where conversation_id = ?", chat);
    }

    @Test
    void aSavedMessageHasItsEventAndARetryAddsNone() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        UUID cid = UUID.randomUUID();
        send(a, chat, cid, "hello").andExpect(status().isCreated());
        send(a, chat, cid, "hello").andExpect(status().isOk());
        assertThat(types(chat)).isEqualTo("member.added,member.added,message.created");
        assertThat(LocalSupabase.query("select message_id || ' ' || user_id || ' ' || kind from public.outbox_events where event_type = 'message.created' and conversation_id = ?", chat))
                .matches("[0-9a-f-]{36} [0-9a-f-]{36} text");
        assertThat(LocalSupabase.count("select count(*) from public.outbox_events where published_at is not null and conversation_id = ?", chat)).isZero();
    }

    @Test
    void aMessageThatIsRolledBackLeavesNoEvent() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        long before = LocalSupabase.count("select count(*) from public.outbox_events where conversation_id = ?", chat);
        try (Connection c = LocalSupabase.db()) {
            c.setAutoCommit(false);
            try (var ps = c.prepareStatement("insert into public.messages (conversation_id, sender_id, seq, client_id, content) values (?, ?, 1, gen_random_uuid(), 'x')")) {
                ps.setObject(1, chat);
                ps.setObject(2, a.id());
                ps.execute();
            }
            c.rollback();
        }
        assertThat(LocalSupabase.count("select count(*) from public.outbox_events where conversation_id = ?", chat)).isEqualTo(before);
    }

    @Test
    void editDeleteAndMembershipChangesAreEvents() throws Exception {
        User a = user(), b = user(), c = user();
        UUID chat = UUID.fromString(body(postAs(a, "/api/v1/conversations", json(Map.of("type", "group", "name", "g", "user_ids", List.of(b.id()))))
                .andExpect(status().isCreated())).get("id").asString());
        UUID m = UUID.fromString(body(send(a, chat, "one").andExpect(status().isCreated())).get("id").asString());
        patchAs(a, "/api/v1/messages/" + m, json(Map.of("content", "two"))).andExpect(status().isOk());
        patchAs(a, "/api/v1/messages/" + m, json(Map.of("content", "two"))).andExpect(status().isOk()); // nothing changed, no event
        deleteAs(a, "/api/v1/messages/" + m).andExpect(status().is2xxSuccessful());
        deleteAs(a, "/api/v1/messages/" + m).andExpect(status().is2xxSuccessful()); // twice is harmless
        postAs(a, "/api/v1/conversations/" + chat + "/members", json(Map.of("user_ids", List.of(c.id())))).andExpect(status().isOk());
        deleteAs(b, "/api/v1/conversations/" + chat + "/members/" + b.id()).andExpect(status().is2xxSuccessful());
        assertThat(types(chat)).contains("message.created,message.edited,message.deleted");
        assertThat(LocalSupabase.count("select count(*) from public.outbox_events where conversation_id = ? and event_type = 'member.added'", chat)).isEqualTo(3);
        assertThat(LocalSupabase.query("select user_id from public.outbox_events where conversation_id = ? and event_type = 'member.removed'", chat)).isEqualTo(b.id().toString());
    }

    @Test
    void theTableIsLockedLikeTheOthers() {
        assertThat(LocalSupabase.query("select relrowsecurity::text from pg_class where oid = 'public.outbox_events'::regclass")).isEqualTo("true");
        for (String role : List.of("anon", "authenticated", "service_role")) {
            assertThat(LocalSupabase.query("select has_table_privilege('" + role + "', 'public.outbox_events', 'select')")).isEqualTo("f");
        }
    }
}
