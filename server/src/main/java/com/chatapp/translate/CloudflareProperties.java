package com.chatapp.translate;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * Message translation through Cloudflare Workers AI. Both blank = translation off (the site shows the original).
 *
 * @param accountId CLOUDFLARE_ACCOUNT_ID
 * @param apiToken  CLOUDFLARE_API_TOKEN, a token allowed to run Workers AI only. Never logged
 * @param apiUrl    Cloudflare's API address; only tests change it
 */
@ConfigurationProperties("cloudflare")
public record CloudflareProperties(String accountId, String apiToken, @DefaultValue("https://api.cloudflare.com") String apiUrl) {

    /** Never prints the token. */
    @Override
    public String toString() {
        return "CloudflareProperties[secrets hidden]";
    }
}
