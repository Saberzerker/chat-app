package com.chatapp.support;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.List;

/** Plain HTTP to the local Storage, the way a browser (links) or the server (secret key) would. Needs Storage running. */
public final class StorageTestApi {

    private static final HttpClient HTTP = HttpClient.newHttpClient();

    private StorageTestApi() {}

    /** A browser sending the file to an upload link. */
    public static HttpResponse<String> put(String url, String contentType, byte[] bytes) {
        return send(HttpRequest.newBuilder(URI.create(url)).header("Content-Type", contentType).PUT(HttpRequest.BodyPublishers.ofByteArray(bytes)).build(),
                HttpResponse.BodyHandlers.ofString());
    }

    /** A browser opening a view link (no key, no token). */
    public static HttpResponse<byte[]> get(String url) {
        return send(HttpRequest.newBuilder(URI.create(url)).GET().build(), HttpResponse.BodyHandlers.ofByteArray());
    }

    /** Storage's API as the server would call it (secret key), or with other keys: apikey and bearer may be null. */
    public static HttpResponse<String> api(String method, String path, String apikey, String bearer, String json) {
        var b = HttpRequest.newBuilder(URI.create(LocalSupabase.API_URL + "/storage/v1" + path))
                .method(method, json == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json));
        if (json != null) {
            b.header("Content-Type", "application/json");
        }
        if (apikey != null) {
            b.header("apikey", apikey);
        }
        if (bearer != null) {
            b.header("Authorization", "Bearer " + bearer);
        }
        return send(b.build(), HttpResponse.BodyHandlers.ofString());
    }

    /** Is a file stored under this path? (Looked at with the secret key.) */
    public static boolean exists(String path) {
        return api("GET", "/object/authenticated/attachments/" + path, LocalSupabase.SECRET_KEY, null, null).statusCode() == 200;
    }

    public static void delete(List<String> paths) {
        if (!paths.isEmpty()) {
            api("DELETE", "/object/attachments", LocalSupabase.SECRET_KEY, null,
                    LocalSupabase.JSON.writeValueAsString(java.util.Map.of("prefixes", paths)));
        }
    }

    private static <T> HttpResponse<T> send(HttpRequest r, HttpResponse.BodyHandler<T> h) {
        try {
            return HTTP.send(r, h);
        } catch (IOException | InterruptedException e) {
            throw new IllegalStateException("Cannot reach local Storage (is Storage switched on in supabase/config.toml and Supabase restarted?)", e);
        }
    }
}
