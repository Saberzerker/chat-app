package com.chatapp.auth;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * The demo accounts' profiles and their one sample 1-1 chat. Safe to call any time and from many threads:
 * it does nothing when everything is there, and fills in whatever an accident removed. The chat (with its
 * sample messages) is only made when it does not exist, so visitors' messages stay and samples never repeat.
 * The accounts themselves must already exist in Supabase (profiles point at them).
 */
@Component
public class DemoData {

    /** Fixed ids: a real person's account can never be mistaken for a demo one. The same ids are in the migration. */
    static final UUID ALICE = UUID.fromString("a11ce000-0000-4000-8000-000000000001");
    static final UUID BOB = UUID.fromString("b0b00000-0000-4000-8000-000000000002");
    /** The one list of demo account ids; other features ask here (PATCH /me refuses them). */
    public static final java.util.Set<UUID> IDS = java.util.Set.of(ALICE, BOB);

    /** Who says what, in order. true means Alice. */
    private static final List<Object[]> SAMPLES = List.of(
            new Object[] {true, "Hi Bob! Welcome to the chat demo."},
            new Object[] {false, "Hey Alice! Good to see you here."},
            new Object[] {true, "Messages arrive live, so try sending one."},
            new Object[] {false, "I will see it straight away, and I can answer from my side."},
            new Object[] {true, "Open the app in a second window as Bob to watch it happen."},
            new Object[] {false, "Have fun, and thanks for stopping by!"});

    private final JdbcClient db;

    DemoData(JdbcClient db) {
        this.db = db;
    }

    @Transactional
    void ensure() {
        String key = ALICE + ":" + BOB; // ALICE sorts before BOB, the same rule as ConversationService
        // Profiles could be edited before PATCH /me refused demo accounts: put the standard name back, clear the bio.
        db.sql("""
                update public.profiles set display_name = case id when :a then 'Alice' else 'Bob' end, bio = null
                where id in (:a, :b) and (bio is not null or display_name <> case id when :a then 'Alice' else 'Bob' end)""")
                .param("a", ALICE).param("b", BOB).update();
        boolean complete = Boolean.TRUE.equals(db.sql("""
                select (select count(*) from public.profiles
                        where (id = :a and username = 'alice') or (id = :b and username = 'bob')) = 2
                   and exists (select 1 from public.conversations where direct_key = :key)""")
                .param("a", ALICE).param("b", BOB).param("key", key).query(Boolean.class).single());
        if (complete) {
            return;
        }
        db.sql("""
                insert into public.profiles (id, username, display_name) values (:a, 'alice', 'Alice'), (:b, 'bob', 'Bob')
                on conflict (id) do nothing""").param("a", ALICE).param("b", BOB).update();
        var made = db.sql("""
                insert into public.conversations (type, direct_key, created_by, last_seq, last_message_at)
                values ('direct', :key, :a, :n, :last) on conflict (direct_key) do nothing returning id""")
                .param("key", key).param("a", ALICE).param("n", SAMPLES.size())
                .param("last", Timestamp.from(at(SAMPLES.size()))).query(UUID.class).optional();
        if (made.isEmpty()) {
            return; // someone else made it a moment ago, with its samples
        }
        UUID chat = made.get();
        db.sql("insert into public.conversation_members (conversation_id, user_id) values (:c, :a), (:c, :b)")
                .param("c", chat).param("a", ALICE).param("b", BOB).update();
        for (int i = 0; i < SAMPLES.size(); i++) {
            Object[] m = SAMPLES.get(i);
            db.sql("""
                    insert into public.messages (conversation_id, sender_id, seq, client_id, content, created_at)
                    values (:c, :s, :seq, :cid, :text, :at)""")
                    .param("c", chat).param("s", (boolean) m[0] ? ALICE : BOB).param("seq", i + 1)
                    .param("cid", UUID.nameUUIDFromBytes(("demo-sample-" + (i + 1)).getBytes(java.nio.charset.StandardCharsets.UTF_8)))
                    .param("text", m[1]).param("at", Timestamp.from(at(i + 1))).update();
        }
    }

    /** Sample i was sent a few minutes before the one after it, all within the last hour. */
    private static Instant at(int i) {
        return Instant.now().minus(1, ChronoUnit.HOURS).plus(i * 9L, ChronoUnit.MINUTES);
    }
}
