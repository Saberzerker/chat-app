package com.chatapp.config;

import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.chatapp.ServerApplication;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.SpringApplication;

/** A blank required setting stops the server at start, instead of failing on the first login. */
class RequiredSettingsTests {

    private static final String[] OK = {"--server.port=0", "--app.supabase-url=http://127.0.0.1:1", "--app.site-url=http://localhost:5173",
            "--app.supabase-publishable-key=sb_publishable_x", "--app.supabase-secret-key=sb_secret_x", "--spring.datasource.url=jdbc:postgresql://127.0.0.1:1/none",
            "--spring.datasource.username=n", "--spring.datasource.password=n"};

    private static void start(String... overrides) {
        // A repeated --name=value would be joined with the first one, so drop the defaults that are overridden.
        var args = new java.util.ArrayList<String>();
        for (String ok : OK) {
            String name = ok.substring(0, ok.indexOf('='));
            if (java.util.Arrays.stream(overrides).noneMatch(o -> o.startsWith(name + "="))) {
                args.add(ok);
            }
        }
        args.addAll(java.util.List.of(overrides));
        SpringApplication.run(ServerApplication.class, args.toArray(String[]::new)).close();
    }

    @Test
    void startsWhenAllAreSet() {
        start();
    }

    @ParameterizedTest
    @CsvSource({"app.site-url,siteUrl", "app.supabase-publishable-key,supabasePublishableKey", "app.supabase-secret-key,supabaseSecretKey", "app.supabase-url,supabaseUrl"})
    void blankSettingStopsTheServer(String property, String field) {
        assertThatThrownBy(() -> start("--" + property + "=")).hasStackTraceContaining(field);
    }

    @ParameterizedTest
    @ValueSource(strings = {"localhost:5173", "ftp://x.example", "https://x.example/path", "https://user@x.example", "https://x.example?a=b"})
    void aSiteUrlThatIsNotJustAnAddressStopsTheServer(String bad) {
        assertThatThrownBy(() -> start("--app.site-url=" + bad)).hasStackTraceContaining("SITE_URL");
    }

    @Test
    void aTrailingSlashOnSiteUrlIsAccepted() {
        start("--app.site-url=https://chat.example.com/");
    }
}
