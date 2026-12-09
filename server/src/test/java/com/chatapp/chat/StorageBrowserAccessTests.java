package com.chatapp.chat;

import static com.chatapp.support.LocalSupabase.PUBLISHABLE_KEY;
import static org.assertj.core.api.Assertions.assertThat;

import com.chatapp.support.LocalSupabase;
import com.chatapp.support.StorageTestApi;
import com.chatapp.support.SupabaseTestUsers;
import java.util.UUID;
import java.util.stream.Stream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

/**
 * The bucket "attachments" must be closed to browsers: with the publishable key alone, or with a logged-in user's token,
 * nobody may list, read, write, delete, sign or even see it. Only links made by the server work. Needs Storage running.
 */
class StorageBrowserAccessTests extends AttachmentTestBase {

    /** The test default is a fake address and key; these tests talk to the real local Storage. */
    @DynamicPropertySource
    static void realSupabase(DynamicPropertyRegistry r) {
        r.add("app.supabase-url", () -> LocalSupabase.API_URL);
        r.add("app.supabase-secret-key", () -> LocalSupabase.SECRET_KEY);
    }

    static SupabaseTestUsers.User viewer;
    static String PATH;

    /** The server makes the bucket on first use and a real file goes in the way the server's own flow does it, so "not found" would mean "hidden". */
    @BeforeEach
    void aFileIsThere() throws Exception {
        if (PATH != null) {
            return;
        }
        var owner = user();
        viewer = user();
        UUID chat = startChat(owner, viewer);
        UUID file = upload(owner, chat, "secret.png", "image/png", PNG);
        PATH = owner.id() + "/" + file;
    }

    /** Not the token itself (it does not exist yet when JUnit lists the cases): the test looks it up when it runs. */
    static Stream<Arguments> who() {
        return Stream.of(Arguments.of("publishable key", PUBLISHABLE_KEY, null), Arguments.of("user token", PUBLISHABLE_KEY, "VIEWER"));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("who")
    void cannotReadListWriteDeleteOrSign(String who, String apikey, String bearer) {
        if ("VIEWER".equals(bearer)) {
            bearer = viewer.token();
        }
        String token = bearer; // null: the publishable key alone, as a page without a login sends it
        String[][] tries = {
                {"GET", "/object/authenticated/attachments/" + PATH, null},
                {"GET", "/object/attachments/" + PATH, null},
                {"GET", "/object/public/attachments/" + PATH, null},
                {"POST", "/object/list/attachments", "{\"prefix\":\"\",\"limit\":100}"},
                {"POST", "/object/attachments/" + PATH + "-new", "x"},
                {"PUT", "/object/attachments/" + PATH, "x"},
                {"DELETE", "/object/attachments/" + PATH, null},
                {"DELETE", "/object/attachments", "{\"prefixes\":[\"" + PATH + "\"]}"},
                {"POST", "/object/sign/attachments/" + PATH, "{\"expiresIn\":600}"},
                {"POST", "/object/upload/sign/attachments/" + UUID.randomUUID(), null},
                {"POST", "/object/move", "{\"bucketId\":\"attachments\",\"sourceKey\":\"" + PATH + "\",\"destinationKey\":\"mine.png\"}"},
                {"POST", "/object/copy", "{\"bucketId\":\"attachments\",\"sourceKey\":\"" + PATH + "\",\"destinationKey\":\"mine.png\"}"},
        };
        for (String[] t : tries) {
            var res = StorageTestApi.api(t[0], t[1], apikey, token, t[2]);
            // Row security makes a list, or a delete of named files, answer 200 with nothing in it: that shows no file, so only that exact answer passes.
            boolean emptyList = (t[1].startsWith("/object/list/") || "DELETE".equals(t[0]) && t[1].equals("/object/attachments")) && res.statusCode() == 200 && res.body().trim().equals("[]");
            assertThat(emptyList || res.statusCode() >= 400).as(who + " " + t[0] + " " + t[1] + " -> " + res.body()).isTrue();
            assertThat(res.body()).as(t[1]).doesNotContain("signedURL").doesNotContain("\"token\"");
        }
        // The file is still there, unchanged, and nothing new appeared.
        assertThat(StorageTestApi.exists(PATH)).isTrue();
        assertThat(StorageTestApi.exists("mine.png")).isFalse();
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("who")
    void theBucketAndItsFilesAreNotEvenListed(String who, String apikey, String bearer) {
        if ("VIEWER".equals(bearer)) {
            bearer = viewer.token();
        }
        String token = bearer; // null: the publishable key alone, as a page without a login sends it
        var buckets = StorageTestApi.api("GET", "/bucket", apikey, token, null);
        assertThat(buckets.body()).doesNotContain("attachments");
        var one = StorageTestApi.api("GET", "/bucket/attachments", apikey, token, null);
        assertThat(one.statusCode()).isGreaterThanOrEqualTo(400);
        var list = StorageTestApi.api("POST", "/object/list/attachments", apikey, token, "{\"prefix\":\"" + PATH.split("/")[0] + "\",\"limit\":100}");
        assertThat(list.body()).doesNotContain(PATH.split("/")[1]);
    }

    @Test
    void theBucketIsPrivateAndLimitedInTheDatabase() {
        assertThat(LocalSupabase.query("select public::text from storage.buckets where id = 'attachments'")).isEqualTo("false");
        assertThat(LocalSupabase.query("select file_size_limit::text from storage.buckets where id = 'attachments'")).isEqualTo("52428800");
        assertThat(LocalSupabase.query("select array_to_string(allowed_mime_types, ',') from storage.buckets where id = 'attachments'"))
                .contains("image/png").doesNotContain("svg").doesNotContain("html");
        // No policy anywhere lets a browser role reach storage.objects: the only way in is a link the server makes.
        assertThat(LocalSupabase.count("select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects'")).isZero();
        assertThat(LocalSupabase.query("select relrowsecurity::text from pg_class where oid = 'storage.objects'::regclass")).isEqualTo("true");
    }
}
