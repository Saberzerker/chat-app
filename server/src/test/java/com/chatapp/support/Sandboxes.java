package com.chatapp.support;

import java.util.UUID;

/** Test helpers for demo sandboxes: rows made straight in the database, so a test needs no demo login. */
public final class Sandboxes {

    private Sandboxes() {}

    /** An empty sandbox row. Its alice_id and bob_id are not real accounts. */
    public static UUID create() {
        UUID id = UUID.randomUUID();
        LocalSupabase.exec("insert into public.demo_sandboxes (id, alice_id, bob_id) values (?, ?, ?)",
                id, UUID.randomUUID(), UUID.randomUUID());
        return id;
    }

    /** Puts an existing profile into a sandbox. */
    public static void join(UUID sandbox, UUID user) {
        LocalSupabase.exec("update public.profiles set sandbox_id = ? where id = ?", sandbox, user);
    }

    /** A sandbox row plus a browser key for it (the cookie value), with no accounts. */
    public static String[] createWithKey() {
        UUID id = create();
        String key = com.chatapp.sandbox.Sandboxes.randomSecret();
        LocalSupabase.exec("insert into public.demo_sandbox_keys (key_hash, sandbox_id) values (encode(sha256(convert_to(?, 'UTF8')), 'hex'), ?)", key, id);
        return new String[] {id.toString(), key};
    }

    /** Removes every sandbox with its chats, accounts and profiles (as the cleanup does). */
    public static void deleteAll() {
        LocalSupabase.exec("delete from public.conversations where created_by in (select id from public.profiles where sandbox_id is not null)");
        LocalSupabase.exec("delete from auth.users where id in (select alice_id from public.demo_sandboxes union select bob_id from public.demo_sandboxes)");
        LocalSupabase.exec("delete from public.demo_sandboxes");
        LocalSupabase.exec("delete from public.demo_sandbox_starts");
    }

    public static long count() {
        return LocalSupabase.count("select count(*) from public.demo_sandboxes");
    }
}
