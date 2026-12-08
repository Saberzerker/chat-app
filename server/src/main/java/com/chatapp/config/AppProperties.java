package com.chatapp.config;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;
import org.springframework.validation.annotation.Validated;

/**
 * Settings from the environment. The server refuses to start if a required one is blank.
 *
 * @param supabaseUrl            project URL, e.g. https://abcd.supabase.co (local: http://127.0.0.1:55321)
 * @param featuredUsername       account suggested first in an empty user search; empty means none
 * @param allowedOrigins         websites allowed to call the API from a browser (wildcards such as http://localhost:* ok)
 * @param siteUrl                the website's public address, e.g. https://chat.vercel.app. Every address the server
 *                               hands out, and the only Origin refresh and logout accept, comes from here, never from
 *                               the request's Host or forwarded headers.
 * @param supabasePublishableKey Supabase's publishable key (sb_publishable_...), sent as apikey on login calls
 * @param supabaseSecretKey      Supabase's secret key (sb_secret_...). Goes only to Supabase's admin API (demo login); never logged
 * @param demoEmailDomain        domain of the demo accounts' addresses; no mail is ever sent to them
 * @param supabaseTimeoutSeconds how long any one call to Supabase may take before it counts as unavailable
 */
@Validated
@ConfigurationProperties("app")
public record AppProperties(
        @NotBlank String supabaseUrl,
        String featuredUsername,
        @NotEmpty List<String> allowedOrigins,
        @NotBlank String siteUrl,
        @NotBlank String supabasePublishableKey,
        @NotBlank String supabaseSecretKey,
        @DefaultValue("demo.chat-app.invalid") String demoEmailDomain,
        @DefaultValue("5") int supabaseTimeoutSeconds) {

    /** Never prints the secret key, wherever a settings object ends up in a log or an error. */
    @Override
    public String toString() {
        return "AppProperties[secrets hidden]";
    }

    /** scheme://host[:port] of the website, without a trailing slash. */
    public String siteOrigin() {
        String s = siteUrl.strip().replaceAll("/+$", "");
        if (!s.matches("https?://[^/\s?#@]+")) {
            throw new IllegalStateException("SITE_URL must be the website's address only, like https://chat.example.com (no path)");
        }
        return s;
    }
}
