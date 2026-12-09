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
        private final int status;
        private final String code;

        Failure(String message, boolean sessionOver) {
            this(message, sessionOver, 0, "");
        }

        Failure(String message, boolean sessionOver, int status, String code) {
            super(message);
            this.sessionOver = sessionOver;
            this.status = status;
            this.code = code;
        }

        /** Supabase's HTTP status, or 0 when there was no answer. */
        public int status() {
            return status;
        }

        /** Supabase's error_code, or empty. */
        String code() {
            return code;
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
    private final String secretKey;

    SupabaseAuth(AppProperties props) {
        this.timeout = Duration.ofSeconds(props.supabaseTimeoutSeconds());
        this.http = HttpClient.newBuilder().connectTimeout(timeout).build();
        this.base = props.supabaseUrl().replaceAll("/+$", "") + "/auth/v1";
        this.apikey = props.supabasePublishableKey();
        this.secretKey = props.supabaseSecretKey();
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

    /** A one-time login for one account: who it is for (as Supabase says), what to hand back, and the account as Supabase shows it. */
    record Link(String userId, String hashedToken, JsonNode user) {}

    /** Asks Supabase for a one-time login for this address. No email is sent. 1 admin call. */
    Link generateLink(String email) throws Failure {
        Reply r = admin("POST", "/generate_link", Map.of("type", "magiclink", "email", email));
        String token = r.body.path("hashed_token").asString("");
        if (r.status != 200 || token.isEmpty() || !r.body.path("id").isString()) {
            throw failed(r);
        }
        return new Link(r.body.path("id").asString(), token, r.body);
    }

    /** Uses the one-time login. Fails unless the session really is for expectedUser. 1 call (30 per 5 minutes per address on Supabase). */
    Session verifyLink(String hashedToken, String expectedUser) throws Failure {
        Reply r = post("/verify", null, Map.of("type", "magiclink", "token_hash", hashedToken));
        Session s = toSession(r);
        if (!expectedUser.equals(r.body.path("user").path("id").asString(""))) {
            log.warn("Supabase gave a session for a different account than asked for");
            throw new Failure("Wrong account", false);
        }
        return s;
    }

    /** Sets the address of an existing account (and marks it confirmed). False if there is no such account. */
    boolean repairAccount(String id, String email) throws Failure {
        Reply r = admin("PUT", "/users/" + id, Map.of("email", email, "email_confirm", true));
        if (r.status == 404) {
            return false;
        }
        if (r.status != 200) {
            throw failed(r);
        }
        return true;
    }

    /** Makes a sandbox account with this id. app_metadata (users cannot edit it) marks it so the database keeps its user_metadata empty. */
    void createAccount(String id, String email, String sandboxId) throws Failure {
        Reply r = admin("POST", "/users", Map.of("id", id, "email", email, "email_confirm", true,
                "app_metadata", Map.of("demo_sandbox", sandboxId)));
        if (r.status != 200) {
            throw failed(r);
        }
    }

    void deleteAccount(String id) throws Failure {
        Reply r = admin("DELETE", "/users/" + id, null);
        if (r.status != 200 && r.status != 404) {
            throw failed(r);
        }
    }

    private record Reply(int status, JsonNode body) {}

    private Reply post(String path, String bearer, Map<String, String> json) throws Failure {
        return send("POST", path, apikey, bearer, json);
    }

    /** The secret key goes only through here, only to /admin/ paths, and is never logged or put in an exception. */
    private Reply admin(String method, String path, Object json) throws Failure {
        return send(method, "/admin" + path, secretKey, null, json);
    }

    private Reply send(String method, String path, String key, String bearer, Object json) throws Failure {
        try {
            var b = HttpRequest.newBuilder(URI.create(base + path)).timeout(timeout)
                    .header("apikey", key).header("Content-Type", "application/json")
                    .method(method, json == null ? HttpRequest.BodyPublishers.noBody()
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
        return new Failure("Supabase answered " + r.status, over, r.status, code);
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
