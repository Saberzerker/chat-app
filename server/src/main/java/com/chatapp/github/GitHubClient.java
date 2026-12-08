package com.chatapp.github;

import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

/**
 * The only class that talks to GitHub, so GitHub can be swapped for something else here. It calls only the host in
 * GitHub's API address, never follows a redirect to another host, never sends the token anywhere else, and stops calling
 * for as long as GitHub says to wait.
 */
@Component
public class GitHubClient {

    /** One answer. body is at most the limit asked for; cut is true when GitHub sent more. */
    public record Reply(int status, byte[] body, String etag, boolean hasNext, boolean cut) {}

    private static final Logger log = LoggerFactory.getLogger(GitHubClient.class);
    private static final JsonMapper JSON = JsonMapper.builder().build();
    /** The newest API version; requests without the header would silently get the oldest. */
    static final String API_VERSION = "2026-03-10";
    static final String JSON_ACCEPT = "application/vnd.github+json";
    private static final int MAX_REDIRECTS = 3;

    private final GitHubProperties props;
    private final URI base;
    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(3)).followRedirects(HttpClient.Redirect.NEVER).build();
    /** Epoch millis before which nothing is sent to GitHub. */
    private final AtomicLong waitUntil = new AtomicLong();

    GitHubClient(GitHubProperties props) {
        this.props = props;
        this.base = URI.create(props.apiUrl().replaceAll("/+$", ""));
    }

    /** For tests: forget "wait" instructions so one test's rate limit does not leak into the next. */
    public void clearWait() {
        waitUntil.set(0);
    }

    boolean hasToken() {
        return props.token() != null && !props.token().isBlank();
    }

    /** GET an already-encoded path such as /repos/o/r. etag makes it a conditional request (a 304 costs nothing). */
    Reply get(String path, String accept, String etag, int maxBytes, boolean allowCut) {
        return send(path, accept, etag, null, maxBytes, allowCut);
    }

    /** POST a GraphQL query. Needs a token. */
    Reply graphql(String query, Map<String, Object> variables) {
        Reply r = send("/graphql", JSON_ACCEPT, null, JSON.writeValueAsString(Map.of("query", query, "variables", variables)), 2_000_000, false);
        // GraphQL reports "wait" inside a 200 answer.
        if (r.status() == 200 && new String(r.body(), StandardCharsets.UTF_8).contains("\"RATE_LIMITED\"")) {
            holdOff(60);
            throw GitHubFailure.tryLater(60);
        }
        return r;
    }

    private Reply send(String path, String accept, String etag, String postBody, int maxBytes, boolean allowCut) {
        long left = waitUntil.get() - System.currentTimeMillis();
        if (left > 0) {
            throw GitHubFailure.tryLater((left + 999) / 1000);
        }
        URI uri = URI.create(base + path);
        try {
            for (int hop = 0; hop <= MAX_REDIRECTS; hop++) {
                if (!sameOrigin(uri)) {
                    throw new IOException("redirect left GitHub's API host");
                }
                HttpRequest.Builder b = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(10))
                        .header("Accept", accept).header("X-GitHub-Api-Version", API_VERSION).header("User-Agent", "chat-app-server");
                if (hasToken()) {
                    b.header("Authorization", "Bearer " + props.token());
                }
                if (etag != null) {
                    b.header("If-None-Match", etag);
                }
                if (postBody != null) {
                    b.header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString(postBody));
                } else {
                    b.GET();
                }
                HttpResponse<InputStream> res = http.send(b.build(), HttpResponse.BodyHandlers.ofInputStream());
                int s = res.statusCode();
                if (s == 301 || s == 302 || s == 307 || s == 308) {
                    res.body().close();
                    uri = uri.resolve(res.headers().firstValue("Location").orElseThrow(() -> new IOException("redirect without Location")));
                    continue;
                }
                return handle(res, maxBytes, allowCut);
            }
            throw new IOException("too many redirects");
        } catch (IOException e) {
            log.warn("GitHub call failed: {}", e.getClass().getSimpleName());
            holdOff(10);
            throw GitHubFailure.tryLater(10);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw GitHubFailure.tryLater(5);
        }
    }

    private Reply handle(HttpResponse<InputStream> res, int maxBytes, boolean allowCut) throws IOException {
        int s = res.statusCode();
        long remaining = number(res, "x-ratelimit-remaining", -1);
        long reset = number(res, "x-ratelimit-reset", 0);
        if (remaining == 0 && reset > 0) {
            holdOff(reset - System.currentTimeMillis() / 1000 + 1);
        }
        try (InputStream in = res.body()) {
            if (s == 403 || s == 429) {
                String text = new String(in.readNBytes(4096), StandardCharsets.UTF_8).toLowerCase();
                long wait = res.headers().firstValue("Retry-After").map(v -> parse(v, 60)).orElse(
                        remaining == 0 ? Math.max(1, reset - System.currentTimeMillis() / 1000) : text.contains("rate limit") || s == 429 ? 60 : -1);
                if (wait >= 0) {
                    holdOff(wait);
                    throw GitHubFailure.tryLater(wait);
                }
                return new Reply(s, new byte[0], null, false, false); // a real refusal (blocked repo), not a limit
            }
            if (s == 401) {
                log.error("GitHub rejected GITHUB_TOKEN (expired or wrong); calls fail until it is fixed");
                holdOff(60);
                throw GitHubFailure.tryLater(60);
            }
            if (s >= 500) {
                holdOff(10);
                throw GitHubFailure.tryLater(10);
            }
            if (s != 200) {
                return new Reply(s, new byte[0], res.headers().firstValue("ETag").orElse(null), false, false);
            }
            long length = number(res, "content-length", -1);
            if (length > maxBytes && !allowCut) {
                throw GitHubFailure.tooLarge();
            }
            byte[] body = in.readNBytes(maxBytes + 1); // never more than the limit (plus one byte to notice) in memory
            boolean cut = body.length > maxBytes;
            if (cut && !allowCut) {
                throw GitHubFailure.tooLarge();
            }
            if (cut) {
                body = java.util.Arrays.copyOf(body, maxBytes);
            }
            boolean next = res.headers().allValues("Link").stream().anyMatch(v -> v.contains("rel=\"next\""));
            return new Reply(200, body, res.headers().firstValue("ETag").orElse(null), next, cut);
        }
    }

    private boolean sameOrigin(URI u) {
        return base.getScheme().equalsIgnoreCase(u.getScheme()) && base.getHost().equalsIgnoreCase(u.getHost())
                && base.getPort() == u.getPort() && u.getUserInfo() == null;
    }

    private void holdOff(long seconds) {
        long until = System.currentTimeMillis() + Math.min(3600, Math.max(1, seconds)) * 1000;
        waitUntil.accumulateAndGet(until, Math::max);
    }

    private static long number(HttpResponse<?> res, String header, long fallback) {
        return res.headers().firstValue(header).map(v -> parse(v, fallback)).orElse(fallback);
    }

    private static long parse(String v, long fallback) {
        try {
            return Long.parseLong(v.strip());
        } catch (NumberFormatException e) {
            return fallback;
        }
    }
}
