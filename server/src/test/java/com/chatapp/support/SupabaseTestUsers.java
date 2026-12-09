package com.chatapp.support;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/** Makes real Supabase users for a test class and deletes them (and their profiles) afterwards. */
public final class SupabaseTestUsers {

    public record User(UUID id, String email, String token) {}

    private final List<UUID> created = new ArrayList<>();

    /** userMetaJson is what a user could set themselves; it must never be trusted by the server. */
    public User create(String userMetaJson) {
        String email = "t-" + UUID.randomUUID() + "@example.test";
        String password = "Pw-" + UUID.randomUUID();
        UUID id = LocalSupabase.createUser(email, password, userMetaJson);
        created.add(id);
        return new User(id, email, LocalSupabase.signIn(email, password));
    }

    /** Pretends the user logged in with GitHub: Supabase stores this identity after the real login. */
    public static void addGithubIdentity(UUID userId, String login, String fullName) {
        addGithubIdentity(userId, login, fullName, null);
    }

    public static void addGithubIdentity(UUID userId, String login, String fullName, String avatarUrl) {
        String data = "{\"user_name\":\"" + login + "\",\"full_name\":\"" + fullName + "\""
                + (avatarUrl == null ? "" : ",\"avatar_url\":\"" + avatarUrl + "\"") + "}";
        LocalSupabase.exec("insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at) "
                + "values (?, ?, ?::jsonb, 'github', now(), now(), now())", "gh-" + UUID.randomUUID(), userId, data);
    }

    /** A user row with a profile and no login, for filling the search. */
    public UUID createProfileOnly(String username, String displayName) {
        UUID id = UUID.randomUUID();
        created.add(id);
        LocalSupabase.exec("insert into auth.users (id, email) values (?, ?)", id, id + "@example.test");
        LocalSupabase.exec("insert into public.profiles (id, username, display_name) values (?, ?, ?)", id, username, displayName);
        return id;
    }

    public void deleteAll() {
        // conversations.created_by and messages.sender_id have no cascade, so chats go first.
        for (UUID id : created) {
            LocalSupabase.exec("delete from public.conversations where id in "
                    + "(select conversation_id from public.conversation_members where user_id = ?)", id);
        }
        LocalSupabase.deleteUsers(created);
    }
}
