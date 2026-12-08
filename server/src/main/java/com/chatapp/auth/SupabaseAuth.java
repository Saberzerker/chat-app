package com.chatapp.auth;

import com.chatapp.config.AppProperties;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Map;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * The server's calls to Supabase Auth. Every call has a timeout. Nothing secret is ever logged or put in an
 * exception message: only the status and Supabase's error_code.
 */
@Component
public class SupabaseAuth {

    /** Why a call failed. sessionOver is true only when Supabase definitely says this session cannot continue. */
    public static class Failure extends Exception {
        private final boolean sessionOver;

        Failure(String message, boolean sessionOver) {
            super(message);
            this.sessionOver = sessionOver;
        }

        public boolean sessionOver() {
            return sessionOver;
        }
    }

    private static final Logger log = LoggerFactory.getLogger(SupabaseAuth.class);
    private static final JsonMapper JSON = JsonMapper.builder().build();
    /** Supabase error codes meaning "this refresh token / session is finished" (checked on a 4xx answer only). */
    private static final Set<String> SESSION_OVER = Set.of("refresh_token_not_found", "refresh_token_already_used",
            "session_not_found", "session_expired", "validation_failed", "user_not_found", "user_banned");

    private final HttpClient http;
    private final Duration timeout;
    private final String base;
    private final String apikey;

    SupabaseAuth(AppProperties props) {
        this.timeout = Duration.ofSeconds(props.supabaseTimeoutSeconds());
        this.http = HttpClient.newBuilder().connectTimeout(timeout).build();
        this.base = props.supabaseUrl().replaceAll("/+$", "") + "/auth/v1";
        this.apikey = props.supabasePublishableKey();
    }

    /** The address that sends the browser to GitHub or Google (through Supabase). */
    String authorizeBase() {
        return base + "/authorize";
    }

    /** Swaps the one-time login code for a session. Any failure is a failure of this login. */
    Session exchangeCode(String code, String verifier) throws Failure {
        return toSession(post("/token?grant_type=pkce", null, Map.of("auth_code", code, "code_verifier", verifier)));
    }

    /** Rotates the refresh token. Failure.sessionOver() is true only for a definite "this session is over". */
    public Session refresh(String refreshToken) throws Failure {
        return toSession(post("/token?grant_type=refresh_token", null, Map.of("refresh_token", refreshToken)));
    }

    /** Ends only the session the access token belongs to; the user's other devices stay logged in. */
    void logoutThisDevice(String accessToken) throws Failure {
        Reply r = post("/logout?scope=local", accessToken, null);
        if (r.status != 204 && r.status != 200) {
            throw failed(r);
        }
    }

    private record Reply(int status, JsonNode body) {}

    private Reply post(String path, String bearer, Map<String, String> json) throws Failure {
        try {
            var b = HttpRequest.newBuilder(URI.create(base + path)).timeout(timeout)
                    .header("apikey", apikey).header("Content-Type", "application/json")
                    .POST(json == null ? HttpRequest.BodyPublishers.noBody()
                            : HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(json)));
            if (bearer != null) {
                b.header("Authorization", "Bearer " + bearer);
            }
            HttpResponse<String> res = http.send(b.build(), HttpResponse.BodyHandlers.ofString());
            JsonNode body;
            try {
                body = res.body().isBlank() ? JSON.createObjectNode() : JSON.readTree(res.body());
            } catch (RuntimeException e) {
                body = JSON.createObjectNode();
            }
            return new Reply(res.statusCode(), body);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new Failure("Supabase call interrupted", false);
        } catch (IOException | RuntimeException e) {
            // Timeout, refused connection, bad address. e.getMessage() could echo an address, so it is not kept.
            log.warn("Supabase Auth call failed: {}", e.getClass().getSimpleName());
            throw new Failure("Supabase unavailable", false);
        }
    }

    private Failure failed(Reply r) {
        String code = r.body.path("error_code").asString("");
        boolean over = r.status >= 400 && r.status < 500 && r.status != 408 && r.status != 429 && SESSION_OVER.contains(code);
        log.warn("Supabase Auth answered {} {}", r.status, code);
        return new Failure("Supabase answered " + r.status, over);
    }

    private Session toSession(Reply r) throws Failure {
        if (r.status != 200) {
            throw failed(r);
        }
        String access = r.body.path("access_token").asString("");
        String refresh = r.body.path("refresh_token").asString("");
        int expiresIn = r.body.path("expires_in").asInt(0);
        // The refresh token goes into a cookie, so it must be cookie-safe.
        if (access.isEmpty() || !refresh.matches("[A-Za-z0-9._~-]{1,512}") || expiresIn <= 0) {
            log.warn("Supabase Auth gave an unusable session");
            throw new Failure("Unusable session", false);
        }
        return new Session(access, refresh, expiresIn);
    }
}
