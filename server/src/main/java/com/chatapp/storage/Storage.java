package com.chatapp.storage;

import com.chatapp.config.AppProperties;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

/**
 * The server's calls to Supabase Storage, for the one private bucket {@link #BUCKET}. Browsers never get a key: they get
 * links made here (upload: once per path, 2 hours, set by Storage; download: short). The secret key goes only to Storage,
 * and is never logged or put in an exception. Reused by anything that stores files (attachments now, photos later).
 */
@Component
public class Storage {

    public static final String BUCKET = "attachments";
    private static final Logger log = LoggerFactory.getLogger(Storage.class);
    private static final JsonMapper JSON = JsonMapper.builder().build();
    /** Enough for every magic number we check. */
    public static final int HEAD_BYTES = 32;

    /** Storage did not answer, or answered something unexpected. The caller shows "try again". */
    public static class Unavailable extends RuntimeException {
        Unavailable(String m) {
            super(m);
        }
    }

    /** What is stored under a path: its size and content type as Storage holds them, and the first bytes. */
    public record Probe(long size, String contentType, byte[] head) {}

    private final HttpClient http;
    private final Duration timeout;
    private final String origin;
    private final String base;
    private final String key;

    Storage(AppProperties props) {
        this.timeout = Duration.ofSeconds(props.supabaseTimeoutSeconds());
        this.http = HttpClient.newBuilder().connectTimeout(timeout).build();
        this.origin = props.supabaseUrl().replaceAll("/+$", "");
        this.base = origin + "/storage/v1";
        this.key = props.supabaseSecretKey();
    }

    private volatile boolean bucketReady;

    /**
     * Makes sure the private bucket exists, once per run. The migration makes it on a live project; a local database that was
     * just reset has no bucket (Storage's own tables did not exist when the migration ran), so the first use makes it here.
     * Limits and types are the same as the migration's.
     */
    public void ensureBucket(long maxBytes, java.util.Collection<String> types) {
        if (bucketReady) {
            return;
        }
        if (call("GET", "/bucket/" + BUCKET, null, null).status != 200) {
            Reply r = call("POST", "/bucket", JSON.writeValueAsString(java.util.Map.of("id", BUCKET, "name", BUCKET, "public", false,
                    "file_size_limit", maxBytes, "allowed_mime_types", types)), null);
            if (r.status != 200) {
                throw failed("create bucket", r);
            }
        }
        bucketReady = true;
    }

    /** A link the browser PUTs the file to (Content-Type header = the declared type, body = the bytes). Works once; the path must be unused. */
    public String signedUploadUrl(String path) {
        Reply r = call("POST", "/object/upload/sign/" + BUCKET + "/" + enc(path), null, null);
        String url = r.body.isEmpty() ? "" : JSON.readTree(r.body).path("url").asString("");
        if (r.status != 200 || url.isEmpty()) {
            throw failed("sign upload", r);
        }
        return absolute(url);
    }

    /**
     * A link that reads this path for {@code seconds}. With downloadName the answer carries Content-Disposition: attachment, so a
     * browser saves the file instead of showing it (use it for everything that is not an image, video or audio).
     */
    public String signedDownloadUrl(String path, int seconds, String downloadName) {
        Reply r = call("POST", "/object/sign/" + BUCKET + "/" + enc(path), "{\"expiresIn\":" + seconds + "}", null);
        String url = r.body.isEmpty() ? "" : JSON.readTree(r.body).path("signedURL").asString("");
        if (r.status != 200 || url.isEmpty()) {
            throw failed("sign download", r);
        }
        return absolute(url) + (downloadName == null ? "" : "&download=" + URLEncoder.encode(downloadName, StandardCharsets.UTF_8).replace("+", "%20"));
    }

    private static final Pattern RANGE = Pattern.compile("bytes \\d+-\\d+/(\\d+)");

    /** Empty when nothing is stored there. One ranged read gives size, type and the first bytes. */
    public Optional<Probe> probe(String path) {
        Reply r = call("GET", "/object/authenticated/" + BUCKET + "/" + enc(path), null, "bytes=0-" + (HEAD_BYTES - 1));
        if (r.status == 404 || r.status == 400 && r.body.contains("not_found")) {
            return Optional.empty();
        }
        if (r.status != 200 && r.status != 206) {
            throw failed("read", r);
        }
        long size = r.bytes.length;
        if (r.status == 206) {
            Matcher m = RANGE.matcher(r.contentRange);
            if (!m.matches()) {
                throw new Unavailable("Storage gave no size");
            }
            size = Long.parseLong(m.group(1));
        }
        return Optional.of(new Probe(size, r.contentType, r.bytes.length > HEAD_BYTES ? java.util.Arrays.copyOf(r.bytes, HEAD_BYTES) : r.bytes));
    }

    /** One entry of a listing: a folder (no id) or a file with the time Storage stored it. */
    public record Entry(String name, boolean folder, java.time.Instant createdAt) {}

    /** One page (up to {@code limit}) of what is directly under prefix ("" = the top: one folder per uploader). */
    public List<Entry> list(String prefix, int limit, int offset) {
        String json = JSON.writeValueAsString(java.util.Map.of("prefix", prefix, "limit", limit, "offset", offset,
                "sortBy", java.util.Map.of("column", "name", "order", "asc")));
        Reply r = call("POST", "/object/list/" + BUCKET, json, null);
        if (r.status != 200) {
            throw failed("list", r);
        }
        List<Entry> out = new java.util.ArrayList<>();
        for (var n : JSON.readTree(r.body)) {
            String created = n.path("created_at").asString("");
            out.add(new Entry(n.path("name").asString(""), n.path("id").isNull() || n.path("id").isMissingNode(),
                    created.isEmpty() ? null : java.time.OffsetDateTime.parse(created).toInstant()));
        }
        return out;
    }

    /** Removes the files; paths that are already gone are fine. */
    public void delete(List<String> paths) {
        if (paths.isEmpty()) {
            return;
        }
        Reply r = call("DELETE", "/object/" + BUCKET, JSON.writeValueAsString(java.util.Map.of("prefixes", paths)), null);
        if (r.status != 200) {
            throw failed("delete", r);
        }
    }

    private record Reply(int status, byte[] bytes, String body, String contentType, String contentRange) {}

    private Reply call(String method, String path, String json, String range) {
        try {
            var b = HttpRequest.newBuilder(URI.create(base + path)).timeout(timeout)
                    .header("apikey", key) // only apikey: Supabase swaps in the JWT itself; a sb_secret_ key as a Bearer token is refused
                    .method(method, json == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json));
            if (json != null) {
                b.header("Content-Type", "application/json");
            }
            if (range != null) {
                b.header("Range", range);
            }
            HttpResponse<byte[]> res = http.send(b.build(), HttpResponse.BodyHandlers.ofByteArray());
            String type = res.headers().firstValue("Content-Type").orElse("");
            boolean text = type.contains("json") || res.statusCode() >= 400 || "POST".equals(method) || "DELETE".equals(method);
            return new Reply(res.statusCode(), res.body(), text ? new String(res.body(), StandardCharsets.UTF_8) : "", type,
                    res.headers().firstValue("Content-Range").orElse(""));
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new Unavailable("Storage call interrupted");
        } catch (IOException | RuntimeException e) {
            log.warn("Storage call failed: {}", e.getClass().getSimpleName());
            throw new Unavailable("Storage unavailable");
        }
    }

    private static Unavailable failed(String what, Reply r) {
        log.warn("Storage {} answered {}", what, r.status);
        return new Unavailable("Storage answered " + r.status);
    }

    /** Storage answers with a path starting at /object; browsers need the whole address. */
    private String absolute(String url) {
        return url.startsWith("http") ? url : base + (url.startsWith("/") ? "" : "/") + url;
    }

    /** Each path segment encoded, slashes kept. */
    private static String enc(String path) {
        return String.join("/", java.util.Arrays.stream(path.split("/")).map(s -> URLEncoder.encode(s, StandardCharsets.UTF_8).replace("+", "%20")).toList());
    }
}
