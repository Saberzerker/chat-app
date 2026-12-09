package com.chatapp.database;

import static com.chatapp.support.LocalSupabase.PUBLISHABLE_KEY;
import static com.chatapp.support.LocalSupabase.SECRET_KEY;
import static org.assertj.core.api.Assertions.assertThat;

import com.chatapp.support.LocalSupabase;
import com.chatapp.support.SupabaseTestUsers;
import java.net.http.HttpResponse;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.stream.Stream;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

/**
 * Browsers must not touch the tables through Supabase's own Data API (/rest/v1), with the
 * publishable key alone or with a logged-in user's token. Needs the local Supabase running.
 */
class BrowserAccessTests {

    static final List<String> TABLES = List.of("profiles", "conversations", "conversation_members", "messages", "repo_rooms", "join_requests", "repo_activity",
            "chat_folders", "chat_folder_items", "outbox_events", "attachments", "user_devices", "push_state", "message_mentions");
    static final SupabaseTestUsers users = new SupabaseTestUsers();
    static SupabaseTestUsers.User user;

    @BeforeAll
    static void createUser() {
        user = users.create("{}");
        // A row to find, so an empty answer would mean "hidden", not "nothing there".
        LocalSupabase.exec("insert into public.profiles (id, username, display_name) values (?, ?, 'Row')", user.id(), "row-" + UUID.randomUUID().toString().substring(0, 8));
    }

    @AfterAll
    static void cleanUp() {
        users.deleteAll();
    }

    /** who: publishable key alone, publishable key plus a user's token, and the secret key. */
    static Stream<Arguments> attempts() {
        List<Arguments> out = new ArrayList<>();
        for (String table : TABLES) {
            for (String method : List.of("GET", "POST", "PATCH", "DELETE")) {
                out.add(Arguments.of(table, method, "publishable key", PUBLISHABLE_KEY, null));
                out.add(Arguments.of(table, method, "user token", PUBLISHABLE_KEY, user == null ? "" : user.token()));
                out.add(Arguments.of(table, method, "secret key", SECRET_KEY, null));
            }
        }
        return out.stream();
    }

    @ParameterizedTest(name = "{1} {0} with {2}")
    @MethodSource("attempts")
    void tablesAreClosed(String table, String method, String who, String apikey, String bearer) {
        String query = method.equals("PATCH") || method.equals("DELETE") ? "?" + (table.equals("conversation_members") || table.equals("push_state") || table.equals("message_mentions") ? "user_id" : table.equals("repo_rooms") ? "conversation_id" : table.equals("chat_folder_items") ? "folder_id" : "id") + "=not.is.null" : "";
        String body = method.equals("GET") || method.equals("DELETE") ? null : "{}";
        HttpResponse<String> res = LocalSupabase.request(method, "/rest/v1/" + table + query, apikey, bearer, body);
        assertThat(res.statusCode()).as(res.body()).isIn(401, 403);
        assertThat(res.body()).contains("42501"); // Postgres: permission denied
        // The row is still there and unchanged.
        assertThat(LocalSupabase.count("select count(*) from public.profiles where id = ? and display_name = 'Row'", user.id())).isEqualTo(1);
    }

    @Test
    void nothingToSeeInTheApiSchemaEither() {
        HttpResponse<String> res = LocalSupabase.request("GET", "/rest/v1/", PUBLISHABLE_KEY, null, null);
        assertThat(res.body()).doesNotContain("conversation_members").doesNotContain("\"messages\"");
    }

    @Test
    void exactlyTheFourTablesExistAndAreLockedInTheDatabase() throws Exception {
        try (var c = LocalSupabase.db(); var st = c.createStatement()) {
            List<String> tables = new ArrayList<>();
            try (var rs = st.executeQuery("select tablename from pg_tables where schemaname = 'public' order by 1")) {
                while (rs.next()) {
                    tables.add(rs.getString(1));
                }
            }
            assertThat(tables).containsExactlyInAnyOrderElementsOf(java.util.stream.Stream.concat(TABLES.stream(), java.util.stream.Stream.of("demo_sandboxes", "demo_sandbox_keys", "demo_sandbox_starts")).toList());
            try (var rs = st.executeQuery("select count(*) from pg_tables where schemaname = 'public' and not rowsecurity")) {
                rs.next();
                assertThat(rs.getInt(1)).as("tables without row level security").isZero();
            }
            try (var rs = st.executeQuery("select count(*) from information_schema.role_table_grants where table_schema = 'public' "
                    + "and grantee in ('anon', 'authenticated', 'service_role')")) {
                rs.next();
                assertThat(rs.getInt(1)).as("grants to Supabase's API roles").isZero();
            }
        }
    }
}
