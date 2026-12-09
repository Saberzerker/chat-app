package com.chatapp.sandbox;

import static com.chatapp.support.LocalSupabase.count;
import static com.chatapp.support.LocalSupabase.exec;
import static org.assertj.core.api.Assertions.assertThat;

import com.chatapp.support.LocalSupabase;
import com.chatapp.support.SupabaseTestUsers;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Statement;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;

/**
 * Migration 20261208027000 removes the old shared Alice and Bob and every chat they were in, and only those. It is run
 * here by hand against rows made to look like the live site (the migration itself ran when the database was built).
 */
class OldSharedDemoRemovalTests {

    static final String ALICE = "a11ce000-0000-4000-8000-000000000001";
    static final String BOB = "b0b00000-0000-4000-8000-000000000002";
    static final SupabaseTestUsers users = new SupabaseTestUsers();

    @AfterAll
    static void cleanUp() {
        users.deleteAll();
    }

    static void runMigration() throws Exception {
        String sql = Files.readString(Path.of("..", "supabase", "migrations", "20261208027000_remove_shared_demo.sql"));
        try (var c = LocalSupabase.db(); Statement st = c.createStatement()) {
            st.execute(sql);
        }
    }

    static UUID chat(String key, String creator, String... members) {
        UUID id = UUID.randomUUID();
        exec("insert into public.conversations (id, type, direct_key, created_by) values (?, 'direct', ?, ?::uuid)", id, key, creator);
        for (String m : members) {
            exec("insert into public.conversation_members (conversation_id, user_id) values (?, ?::uuid)", id, m);
        }
        exec("insert into public.messages (conversation_id, sender_id, seq, client_id, content) values (?, ?::uuid, 1, gen_random_uuid(), 'hi')", id, creator);
        return id;
    }

    @Test
    void theSharedAccountsTheirChatsAndTheirChatsWithRealPeopleAreRemovedAndNothingElse() throws Exception {
        exec("delete from public.conversations where created_by in (?::uuid, ?::uuid)", ALICE, BOB);
        exec("delete from auth.users where id in (?::uuid, ?::uuid)", ALICE, BOB);
        exec("insert into auth.users (id, email) values (?::uuid, 'alice@demo.chat-app.invalid'), (?::uuid, 'bob@demo.chat-app.invalid')", ALICE, BOB);
        exec("insert into public.profiles (id, username, display_name) values (?::uuid, 'alice', 'Alice'), (?::uuid, 'bob', 'Bob')", ALICE, BOB);
        UUID real = users.createProfileOnly("old-real-" + UUID.randomUUID().toString().substring(0, 8), "Real");
        UUID other = users.createProfileOnly("old-other-" + UUID.randomUUID().toString().substring(0, 8), "Other");
        UUID sample = chat(ALICE + ":" + BOB, ALICE, ALICE, BOB);
        UUID withReal = chat("old-" + UUID.randomUUID(), real.toString(), real.toString(), ALICE); // a real person started it
        UUID aliceStarted = chat("old-" + UUID.randomUUID(), ALICE, ALICE, other.toString());
        UUID realChat = chat("old-" + UUID.randomUUID(), real.toString(), real.toString(), other.toString());

        runMigration();
        runMigration(); // safe to repeat

        for (UUID gone : new UUID[] {sample, withReal, aliceStarted}) {
            assertThat(count("select count(*) from public.conversations where id = ?", gone)).isZero();
            assertThat(count("select count(*) from public.messages where conversation_id = ?", gone)).isZero();
        }
        assertThat(count("select count(*) from public.profiles where id in (?::uuid, ?::uuid)", ALICE, BOB)).isZero();
        assertThat(count("select count(*) from auth.users where id in (?::uuid, ?::uuid)", ALICE, BOB)).isZero();
        assertThat(count("select count(*) from public.conversations where id = ?", realChat)).isEqualTo(1);
        assertThat(count("select count(*) from public.messages where conversation_id = ?", realChat)).isEqualTo(1);
        assertThat(count("select count(*) from public.profiles where id in (?, ?)", real, other)).isEqualTo(2);
    }
}
