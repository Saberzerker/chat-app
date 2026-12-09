package com.chatapp.github;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * Settings for the repo viewer. Nothing here is required: without a token the calls still work inside GitHub's small
 * no-token limits.
 *
 * @param token               GITHUB_TOKEN: a fine-grained token with "Public repositories" access and no permissions. Blank means none
 * @param apiUrl              GitHub's API address; only tests change it. Redirects may not leave this host
 * @param freshSeconds        how long an answer is used without asking GitHub again (0 asks every time)
 * @param profileFreshSeconds how long a person's GitHub profile numbers (cards) are used without asking again; GitHub is slow to change them
 * @param userFetchesPerMinute how many calls to GitHub one user may cause per minute (answers from the saved copy are free)
 */
@ConfigurationProperties("github")
public record GitHubProperties(
        String token,
        @DefaultValue("https://api.github.com") String apiUrl,
        @DefaultValue("60") int freshSeconds,
        @DefaultValue("14400") int profileFreshSeconds,
        @DefaultValue("20") int userFetchesPerMinute) {

    /** Never prints the token. */
    @Override
    public String toString() {
        return "GitHubProperties[secrets hidden]";
    }
}
