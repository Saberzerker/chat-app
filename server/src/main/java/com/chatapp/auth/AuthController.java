package com.chatapp.auth;

import static com.chatapp.auth.AuthSessions.LOGIN_COOKIE;
import static com.chatapp.auth.AuthSessions.REFRESH_COOKIE;

import com.chatapp.config.AppProperties;
import com.chatapp.sandbox.Sandboxes;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.Set;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.CookieValue;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.util.UriComponentsBuilder;

/**
 * Login with GitHub or Google through Supabase (PKCE, done here), then a cookie session.
 * Public addresses come from SITE_URL only: the browser talks to the website, which forwards /api to us.
 */
@RestController
@RequestMapping("/api/v1/auth")
class AuthController {

    /** Where every failed login goes: the website, with this one fixed marker and nothing from the request. */
    static final String FAILURE_MARKER = "/?login=failed";

    private static final Logger log = LoggerFactory.getLogger(AuthController.class);
    private static final Set<String> PROVIDERS = Set.of("github", "google");
    private static final Pattern VERIFIER = Pattern.compile("[A-Za-z0-9_-]{43}");
    private static final Pattern REFRESH_TOKEN = Pattern.compile("[^\\s]{1,512}");
    private static final tools.jackson.databind.json.JsonMapper JSON = tools.jackson.databind.json.JsonMapper.builder().build();
    private static final SecureRandom RANDOM = new SecureRandom();

    private final SupabaseAuth supabase;
    private final AuthSessions sessions;
    private final DemoLogin demo;
    private final DemoCleanup demoCleanup;
    private final String siteOrigin;

    AuthController(SupabaseAuth supabase, AuthSessions sessions, DemoLogin demo, DemoCleanup demoCleanup, AppProperties props) {
        this.supabase = supabase;
        this.sessions = sessions;
        this.demo = demo;
        this.demoCleanup = demoCleanup;
        this.siteOrigin = props.siteOrigin(); // also stops the server at start if SITE_URL is malformed
    }

    /**
     * Sends the browser to Supabase, which sends it to the provider. Asks for no extra permissions: no scopes are
     * passed, so only Supabase's defaults (name, email, avatar) are requested. The PKCE secret goes into a short cookie.
     */
    @GetMapping("/login/{provider}")
    ResponseEntity<Void> login(@PathVariable String provider,
            @RequestParam(name = "return_to", required = false) String returnTo,
            @CookieValue(name = LOGIN_COOKIE, required = false) String pending) {
        if (!PROVIDERS.contains(provider)) {
            return noStore(ResponseEntity.status(HttpStatus.NOT_FOUND)).build();
        }
        // A second tab reuses the first tab's secret, so both logins can finish whichever order they come back in.
        String[] old = readLoginCookie(pending);
        String verifier = old != null ? old[0] : randomVerifier();
        String path = ReturnPath.clean(returnTo);
        String url = UriComponentsBuilder.fromUriString(supabase.authorizeBase())
                .queryParam("provider", provider)
                .queryParam("redirect_to", siteOrigin + "/api/v1/auth/callback")
                .queryParam("code_challenge", challenge(verifier))
                .queryParam("code_challenge_method", "s256")
                .encode().build().toUriString();
        return noStore(ResponseEntity.status(HttpStatus.FOUND))
                .header(HttpHeaders.LOCATION, url)
                .header(HttpHeaders.SET_COOKIE, AuthSessions.loginCookie(verifier + "." + b64(path == null ? "/" : path)))
                .build();
    }

    /**
     * Supabase sends the browser back here with a one-time code (or an error, e.g. the person pressed Cancel).
     * Success: refresh cookie and on to the website. Anything else: the website with the fixed failure marker.
     * The login cookie is cleared every time. Nothing from the request is ever copied into the redirect.
     */
    @GetMapping("/callback")
    ResponseEntity<Void> callback(@RequestParam(required = false) String code, @RequestParam(required = false) String error,
            @CookieValue(name = LOGIN_COOKIE, required = false) String pending) {
        String[] own = readLoginCookie(pending);
        var out = noStore(ResponseEntity.status(HttpStatus.FOUND)).header(HttpHeaders.SET_COOKIE, AuthSessions.clearLoginCookie());
        if (error == null && own != null && code != null && !code.isBlank() && code.length() <= 512) {
            try {
                Session s = supabase.exchangeCode(code, own[0]);
                return out.header(HttpHeaders.SET_COOKIE, AuthSessions.refreshCookie(s.refreshToken()))
                        .header(HttpHeaders.LOCATION, siteOrigin + own[1]).build();
            } catch (SupabaseAuth.Failure e) {
                log.info("Login failed at the code exchange");
            }
        } else {
            log.info("Login callback refused (cancelled, or no cookie from this browser, or no code)");
        }
        return out.header(HttpHeaders.LOCATION, siteOrigin + FAILURE_MARKER).build();
    }

    /**
     * New access token from the cookie. 401 + cookie cleared only when Supabase says the session is over;
     * 503 (cookie kept) when Supabase is slow, limiting us or failing, so a blip never logs anyone out.
     */
    @PostMapping("/refresh")
    ResponseEntity<?> refresh(@RequestHeader(name = HttpHeaders.ORIGIN, required = false) String origin,
            @CookieValue(name = REFRESH_COOKIE, required = false) String token) {
        if (!siteOrigin.equals(origin)) {
            return noStore(ResponseEntity.status(HttpStatus.FORBIDDEN)).build();
        }
        if (token == null || !REFRESH_TOKEN.matcher(token).matches()) {
            return over(token != null);
        }
        try {
            return sessions.start(supabase.refresh(token));
        } catch (SupabaseAuth.Failure e) {
            return e.sessionOver() ? over(true)
                    : noStore(ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)).header(HttpHeaders.RETRY_AFTER, "2").build();
        }
    }

    /**
     * Logs in as Alice or Bob of this browser's own demo sandbox, making a sandbox if the browser has none (its cookie
     * holds the key). Answers and cookie are the same as refresh, plus the sandbox cookie.
     * 400 for any other name, 403 for another website, 429 + Retry-After when this address made too many sandboxes,
     * 503 + Retry-After when Supabase is struggling or the server is full.
     */
    @PostMapping("/demo")
    ResponseEntity<?> demoLogin(@RequestHeader(name = HttpHeaders.ORIGIN, required = false) String origin,
            @CookieValue(name = AuthSessions.SANDBOX_COOKIE, required = false) String key,
            @RequestBody(required = false) String body, HttpServletRequest request) {
        if (!siteOrigin.equals(origin)) {
            return noStore(ResponseEntity.status(HttpStatus.FORBIDDEN)).build();
        }
        String name = field(body, "username");
        if (!DemoLogin.isDemoName(name)) {
            return noStore(ResponseEntity.status(HttpStatus.BAD_REQUEST)).build();
        }
        try {
            var in = demo.login(name, key, clientIp(request));
            return sessions.start(in.session(), in.key());
        } catch (Sandboxes.RateLimited e) {
            return noStore(ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)).header(HttpHeaders.RETRY_AFTER, String.valueOf(e.retryAfterSeconds())).build();
        } catch (Sandboxes.Full e) {
            return noStore(ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)).header(HttpHeaders.RETRY_AFTER, "600").build();
        } catch (SupabaseAuth.Failure e) {
            return unavailable(e);
        }
    }

    /**
     * Joins the sandbox a share link points at, as Alice or Bob, from another browser (it gets a sandbox cookie of its own).
     * 400 for a bad body or token, 403 for another website, 404 when the link is wrong or its sandbox has ended.
     */
    @PostMapping("/demo/join")
    ResponseEntity<?> demoJoin(@RequestHeader(name = HttpHeaders.ORIGIN, required = false) String origin,
            @CookieValue(name = AuthSessions.SANDBOX_COOKIE, required = false) String key, @RequestBody(required = false) String body) {
        if (!siteOrigin.equals(origin)) {
            return noStore(ResponseEntity.status(HttpStatus.FORBIDDEN)).build();
        }
        String name = field(body, "username");
        String token = field(body, "token");
        if (!DemoLogin.isDemoName(name) || !Sandboxes.wellFormed(token)) {
            return noStore(ResponseEntity.status(HttpStatus.BAD_REQUEST)).build();
        }
        try {
            var in = demo.join(token, name, key);
            return in.isEmpty() ? noStore(ResponseEntity.status(HttpStatus.NOT_FOUND)).build() : sessions.start(in.get().session(), in.get().key());
        } catch (SupabaseAuth.Failure e) {
            return unavailable(e);
        }
    }

    private static ResponseEntity<?> unavailable(SupabaseAuth.Failure e) {
        return noStore(ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)).header(HttpHeaders.RETRY_AFTER, e.status() == 429 ? "30" : "2").build();
    }

    /**
     * The visitor's address for the per-address limit: X-Real-IP (Vercel puts the visitor there; Tailscale Funnel replaces
     * X-Forwarded-For with Vercel's address), else the first X-Forwarded-For entry, else the connection's.
     * shortcut: a caller who reaches the server directly can invent it and dodge the limit per address; the total cap
     * still holds. Upgrade when the server is only reachable through the website's host.
     */
    private static String clientIp(HttpServletRequest request) {
        for (String header : new String[] {"X-Real-IP", "X-Forwarded-For"}) {
            String value = request.getHeader(header);
            String first = value == null ? "" : value.split(",", 2)[0].strip();
            if (!first.isEmpty() && first.length() <= 64) {
                return first;
            }
        }
        return request.getRemoteAddr();
    }

    /**
     * Ends this device's session (other devices stay logged in) and clears the cookies, even when Supabase is down.
     * It also ends this browser's demo sandbox, unless another browser joined it by its share link.
     * Needs only the cookie: it is swapped for an access token, which Supabase wants to find the session.
     */
    @PostMapping("/logout")
    ResponseEntity<Void> logout(@RequestHeader(name = HttpHeaders.ORIGIN, required = false) String origin,
            @CookieValue(name = REFRESH_COOKIE, required = false) String token,
            @CookieValue(name = AuthSessions.SANDBOX_COOKIE, required = false) String sandboxKey) {
        if (!siteOrigin.equals(origin)) {
            return noStore(ResponseEntity.status(HttpStatus.FORBIDDEN)).build();
        }
        if (Sandboxes.wellFormed(sandboxKey)) {
            demoCleanup.leave(sandboxKey);
        }
        if (token != null && REFRESH_TOKEN.matcher(token).matches()) {
            try {
                supabase.logoutThisDevice(supabase.refresh(token).accessToken());
            } catch (SupabaseAuth.Failure e) {
                log.warn("Logout could not end the session at Supabase (session over: {})", e.sessionOver());
            }
        }
        return noStore(ResponseEntity.status(HttpStatus.NO_CONTENT))
                .header(HttpHeaders.SET_COOKIE, AuthSessions.clearRefreshCookie(), AuthSessions.clearSandboxCookie()).build();
    }

    /** The text field of a JSON object body, or null for anything else (parsed here so a bad body is a plain 400). */
    private static String field(String body, String field) {
        try {
            var value = body == null ? null : JSON.readTree(body).path(field);
            return value != null && value.isString() ? value.asString() : null;
        } catch (RuntimeException e) {
            return null;
        }
    }

    private static ResponseEntity<Void> over(boolean clear) {
        var r = noStore(ResponseEntity.status(HttpStatus.UNAUTHORIZED));
        return (clear ? r.header(HttpHeaders.SET_COOKIE, AuthSessions.clearRefreshCookie()) : r).build();
    }

    private static ResponseEntity.BodyBuilder noStore(ResponseEntity.BodyBuilder b) {
        return b.header(HttpHeaders.CACHE_CONTROL, "no-store");
    }

    /** {verifier, path} from our own cookie, or null if it is missing or not what we wrote. */
    private static String[] readLoginCookie(String cookie) {
        if (cookie == null) {
            return null;
        }
        int dot = cookie.indexOf('.');
        if (dot != 43 || !VERIFIER.matcher(cookie.substring(0, dot)).matches()) {
            return null;
        }
        try {
            String path = ReturnPath.clean(new String(Base64.getUrlDecoder().decode(cookie.substring(dot + 1)), StandardCharsets.UTF_8));
            return new String[] {cookie.substring(0, dot), path == null ? "/" : path};
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private static String b64(String s) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(s.getBytes(StandardCharsets.UTF_8));
    }

    private static String randomVerifier() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes); // 43 characters
    }

    private static String challenge(String verifier) {
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII));
            return Base64.getUrlEncoder().withoutPadding().encodeToString(hash);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
