package com.chatapp.support;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.Function;

/**
 * A stand-in for Supabase's login endpoints, because GitHub and Google cannot run on a laptop. Tests set what it
 * answers next and read what the server sent it. Used for the code exchange and for failures (slow, 429, 500).
 */
public final class FakeSupabase implements AutoCloseable {

    public record Request(String method, String pathAndQuery, String apikey, String authorization, String body) {}

    public record Reply(int status, String json, long delayMillis) {
        public static Reply ok(String access, String refresh) {
            return new Reply(200, "{\"access_token\":\"" + access + "\",\"refresh_token\":\"" + refresh
                    + "\",\"expires_in\":3600,\"token_type\":\"bearer\"}", 0);
        }

        public static Reply error(int status, String code) {
            return new Reply(status, "{\"code\":" + status + ",\"error_code\":\"" + code + "\",\"msg\":\"x\"}", 0);
        }

        public static Reply slow(long millis) {
            return new Reply(200, "{}", millis);
        }
    }

    public final List<Request> requests = new CopyOnWriteArrayList<>();
    private volatile Function<Request, Reply> answer = r -> Reply.error(500, "unexpected");
    private final HttpServer server;

    public FakeSupabase() {
        try {
            server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        server.createContext("/", this::handle);
        server.setExecutor(java.util.concurrent.Executors.newCachedThreadPool());
        server.start();
    }

    public String url() {
        return "http://127.0.0.1:" + server.getAddress().getPort();
    }

    public void answerWith(Function<Request, Reply> f) {
        answer = f;
    }

    public void answerWith(Reply r) {
        answer = req -> r;
    }

    public void reset() {
        requests.clear();
        answer = r -> Reply.error(500, "unexpected");
    }

    private void handle(HttpExchange ex) throws IOException {
        String body = new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
        String uri = ex.getRequestURI().toString();
        var req = new Request(ex.getRequestMethod(), uri, ex.getRequestHeaders().getFirst("apikey"),
                ex.getRequestHeaders().getFirst("Authorization"), body);
        requests.add(req);
        Reply r = answer.apply(req);
        try {
            Thread.sleep(r.delayMillis());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        byte[] out = r.json().getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().add("Content-Type", "application/json");
        try {
            if (r.status() == 204) {
                ex.sendResponseHeaders(204, -1);
            } else {
                ex.sendResponseHeaders(r.status(), out.length);
                ex.getResponseBody().write(out);
            }
        } catch (IOException gone) {
            // the server gave up waiting (timeout test)
        } finally {
            ex.close();
        }
    }

    @Override
    public void close() {
        server.stop(0);
    }
}
