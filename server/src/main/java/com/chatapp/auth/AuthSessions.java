package com.chatapp.auth;

import java.time.Duration;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Component;

/**
 * How a browser session starts and ends: the refresh token lives only in one strict cookie, the browser gets
 * only the short access token. Refresh uses this, and so can any other login (S2-2's demo login calls start()).
 */
@Component
public class AuthSessions {

    /** __Host- makes browsers insist on Secure, Path=/ and no Domain, so no other site or subdomain can plant or replace it. */
    static final String REFRESH_COOKIE = "__Host-refresh";
    /** Holds the PKCE secret (and wanted page) between "log in" and the callback. */
    static final String LOGIN_COOKIE = "__Host-login";
    /** Holds this browser's key to its demo sandbox (the server keeps only a hash of it). */
    static final String SANDBOX_COOKIE = "__Host-sandbox";
    static final Duration REFRESH_LIFETIME = Duration.ofDays(7);
    /** As long as the session, so logging out still finds the sandbox to end. */
    static final Duration SANDBOX_LIFETIME = REFRESH_LIFETIME;
    static final Duration LOGIN_LIFETIME = Duration.ofMinutes(10);

    /** The only thing a browser is told about a session. */
    public record TokenBody(String accessToken, int expiresIn) {}

    private static ResponseCookie.ResponseCookieBuilder base(String name, String value, String sameSite, Duration maxAge) {
        return ResponseCookie.from(name, value).httpOnly(true).secure(true).path("/").sameSite(sameSite).maxAge(maxAge);
    }

    /** Strict: sent only when the website itself calls the API. */
    static String refreshCookie(String refreshToken) {
        return base(REFRESH_COOKIE, refreshToken, "Strict", REFRESH_LIFETIME).build().toString();
    }

    static String sandboxCookie(String key) {
        return base(SANDBOX_COOKIE, key, "Strict", SANDBOX_LIFETIME).build().toString();
    }

    static String clearSandboxCookie() {
        return base(SANDBOX_COOKIE, "", "Strict", Duration.ZERO).build().toString();
    }

    static String clearRefreshCookie() {
        return base(REFRESH_COOKIE, "", "Strict", Duration.ZERO).build().toString();
    }

    /** Lax, because the browser comes back from GitHub or Google by a link, and Strict cookies are not sent then. */
    static String loginCookie(String value) {
        return base(LOGIN_COOKIE, value, "Lax", LOGIN_LIFETIME).build().toString();
    }

    static String clearLoginCookie() {
        return base(LOGIN_COOKIE, "", "Lax", Duration.ZERO).build().toString();
    }

    /** Starts (or renews) a session: sets the cookie, answers with the access token and its lifetime only. */
    public ResponseEntity<TokenBody> start(Session s) {
        return start(s, null);
    }

    /** The same, also setting the demo sandbox cookie when sandboxKey is not null. */
    ResponseEntity<TokenBody> start(Session s, String sandboxKey) {
        var out = ResponseEntity.ok().header(HttpHeaders.SET_COOKIE, refreshCookie(s.refreshToken()));
        if (sandboxKey != null) {
            out.header(HttpHeaders.SET_COOKIE, sandboxCookie(sandboxKey));
        }
        return out
                .header(HttpHeaders.CACHE_CONTROL, "no-store")
                .body(new TokenBody(s.accessToken(), s.expiresIn()));
    }
}
