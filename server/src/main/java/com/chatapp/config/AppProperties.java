package com.chatapp.config;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

/**
 * Settings from the environment. The server refuses to start if a required one is blank.
 *
 * @param supabaseUrl      project URL, e.g. https://abcd.supabase.co (local: http://127.0.0.1:54321)
 * @param featuredUsername account suggested first in an empty user search; empty means none
 * @param allowedOrigins   websites allowed to call the API from a browser (wildcards such as http://localhost:* ok)
 */
@Validated
@ConfigurationProperties("app")
public record AppProperties(
        @NotBlank String supabaseUrl,
        String featuredUsername,
        @NotEmpty List<String> allowedOrigins) {}
