package com.chatapp.support;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.Executors;
import java.util.function.Function;

/** A stand-in for GitHub's API, so tests need neither the internet nor a token. Tests set what it answers. */
public final class FakeGitHub implements AutoCloseable {

    /** target is the raw path and query exactly as the server sent them; headers are lower-case. */
    public record Req(String method, String target, Map<String, String> headers, String body) {}

    public record Res(int status, String body, Map<String, String> headers) {
        public static Res json(String body) {
            return new Res(200, body, Map.of());
        }

        public static Res json(String body, String... headers) {
            Map<String, String> h = new HashMap<>();
            for (int i = 0; i < headers.length; i += 2) {
                h.put(headers[i], headers[i + 1]);
            }
            return new Res(200, body, h);
        }

        public static Res status(int status) {
            return new Res(status, "{\"message\":\"x\"}", Map.of());
        }

        public static Res status(int status, String... headers) {
            Map<String, String> h = new HashMap<>();
            for (int i = 0; i < headers.length; i += 2) {
                h.put(headers[i], headers[i + 1]);
            }
            return new Res(status, "{\"message\":\"x\"}", h);
        }
    }

    public final List<Req> requests = new CopyOnWriteArrayList<>();
    private volatile Function<Req, Res> handler = r -> Res.status(404);
    private volatile long delayMillis;
    private final HttpServer server;

    public FakeGitHub() {
        try {
            server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        server.createContext("/", this::handle);
        server.setExecutor(Executors.newCachedThreadPool());
        server.start();
    }

    public String url() {
        return "http://127.0.0.1:" + server.getAddress().getPort();
    }

    public void answerWith(Function<Req, Res> f) {
        handler = f;
    }

    public void delay(long millis) {
        delayMillis = millis;
    }

    public void reset() {
        requests.clear();
        handler = r -> Res.status(404);
        delayMillis = 0;
    }

    /** How many requests so far had a target starting with this. */
    public long count(String prefix) {
        return requests.stream().filter(r -> r.target().startsWith(prefix)).count();
    }

    private void handle(HttpExchange x) throws IOException {
        Map<String, String> headers = new HashMap<>();
        x.getRequestHeaders().forEach((k, v) -> headers.put(k.toLowerCase(), v.get(0)));
        String target = x.getRequestURI().getRawPath() + (x.getRequestURI().getRawQuery() == null ? "" : "?" + x.getRequestURI().getRawQuery());
        Req req = new Req(x.getRequestMethod(), target, headers, new String(x.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
        requests.add(req);
        try {
            if (delayMillis > 0) {
                Thread.sleep(delayMillis);
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        Res res = handler.apply(req);
        byte[] out = res.body().getBytes(StandardCharsets.UTF_8);
        res.headers().forEach((k, v) -> x.getResponseHeaders().add(k, v));
        x.getResponseHeaders().add("Content-Type", "application/json");
        if (res.status() == 304) {
            x.sendResponseHeaders(304, -1);
        } else {
            x.sendResponseHeaders(res.status(), out.length);
            x.getResponseBody().write(out);
        }
        x.close();
    }

    @Override
    public void close() {
        server.stop(0);
    }
}
