package com.chatapp.support;

import com.nimbusds.jose.JOSEException;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.JWSSigner;
import com.nimbusds.jose.crypto.ECDSASigner;
import com.nimbusds.jose.jwk.ECKey;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.SQLException;
import java.time.Instant;
import java.util.Date;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Finds the local Supabase (started with `npx supabase@2.122.0 start` from the repo root) and talks to it.
 * Nothing is hard-coded: addresses and keys come from `supabase status -o env` at test time.
 * If it is not running, tests FAIL with a clear message; they are never skipped.
 */
public final class LocalSupabase {

    public static final JsonMapper JSON = JsonMapper.builder().build();
    public static final String API_URL;
    public static final String PUBLISHABLE_KEY;
    public static final String SECRET_KEY;
    public static final String JWT_SECRET;
    public static final String DB_URL;
    public static final String DB_USER;
    public static final String DB_PASSWORD;
    public static final ECKey SIGNING_KEY;

    private static final HttpClient HTTP = HttpClient.newHttpClient();

    static {
        Path repo = Path.of("..").toAbsolutePath().normalize();
        Map<String, String> env = status(repo);
        API_URL = need(env, "API_URL");
        PUBLISHABLE_KEY = need(env, "PUBLISHABLE_KEY");
        SECRET_KEY = need(env, "SECRET_KEY");
        JWT_SECRET = need(env, "JWT_SECRET");
        URI db = URI.create(need(env, "DB_URL")); // postgresql://user:password@host:port/db
        String[] userInfo = db.getUserInfo().split(":", 2);
        DB_USER = userInfo[0];
        DB_PASSWORD = userInfo[1];
        DB_URL = "jdbc:postgresql://" + db.getHost() + ":" + db.getPort() + db.getPath();
        try {
            SIGNING_KEY = ECKey.parse(JSON.readTree(Files.readString(repo.resolve("supabase/signing_keys.json"))).get(0).toString());
        } catch (Exception e) {
            throw new IllegalStateException("Cannot read supabase/signing_keys.json. Create it once with: "
                    + "echo [] > supabase/signing_keys.json && npx supabase@2.122.0 gen signing-key --algorithm ES256 --append, "
                    + "then restart Supabase.", e);
        }
    }

    private LocalSupabase() {}

    private static Map<String, String> status(Path repo) {
        String msg = "Local Supabase is NOT running (or not reachable), so this test cannot run. "
                + "From the repo root run: npx supabase@2.122.0 start   (Docker Desktop must be on).";
        try {
            boolean windows = System.getProperty("os.name").toLowerCase().contains("win");
            String[] cmd = {windows ? "npx.cmd" : "npx", "--yes", "supabase@2.122.0", "status", "-o", "env"};
            Process p = new ProcessBuilder(cmd).directory(repo.toFile()).redirectErrorStream(true).start();
            String out = new String(p.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
            if (!p.waitFor(120, TimeUnit.SECONDS) || p.exitValue() != 0) {
                throw new IllegalStateException(msg + " Output was: " + out.replaceAll("(?s)sb_[a-z]+_\\S+", "<hidden>"));
            }
            Map<String, String> env = new HashMap<>();
            for (String line : out.split("\\R")) {
                int eq = line.indexOf('=');
                if (eq > 0 && line.matches("[A-Z_]+=.*")) {
                    env.put(line.substring(0, eq), line.substring(eq + 1).replaceAll("^\"|\"$", ""));
                }
            }
            return env;
        } catch (IOException | InterruptedException e) {
            throw new IllegalStateException(msg, e);
        }
    }

    private static String need(Map<String, String> env, String key) {
        String v = env.get(key);
        if (v == null || v.isBlank()) {
            throw new IllegalStateException("Local Supabase is running but `supabase status -o env` has no " + key
                    + ". Update the Supabase CLI to 2.122.0 or newer.");
        }
        return v;
    }

    public static String issuer() {
        return API_URL + "/auth/v1";
    }

    // ---- database (as the owner, like Spring) ----

    public static Connection db() throws SQLException {
        return DriverManager.getConnection(DB_URL, DB_USER, DB_PASSWORD);
    }

    public static void exec(String sql, Object... args) {
        try (Connection c = db(); PreparedStatement ps = c.prepareStatement(sql)) {
            for (int i = 0; i < args.length; i++) {
                ps.setObject(i + 1, args[i]);
            }
            ps.execute();
        } catch (SQLException e) {
            throw new IllegalStateException(e);
        }
    }

    public static long count(String sql, Object... args) {
        try (Connection c = db(); PreparedStatement ps = c.prepareStatement(sql)) {
            for (int i = 0; i < args.length; i++) {
                ps.setObject(i + 1, args[i]);
            }
            try (var rs = ps.executeQuery()) {
                rs.next();
                return rs.getLong(1);
            }
        } catch (SQLException e) {
            throw new IllegalStateException(e);
        }
    }

    public static String query(String sql, Object... args) {
        try (Connection c = db(); PreparedStatement ps = c.prepareStatement(sql)) {
            for (int i = 0; i < args.length; i++) {
                ps.setObject(i + 1, args[i]);
            }
            try (var rs = ps.executeQuery()) {
                rs.next();
                return rs.getString(1);
            }
        } catch (SQLException e) {
            throw new IllegalStateException(e);
        }
    }

    // ---- Supabase Auth (admin calls use the secret key; sign-in uses the publishable key) ----

    /** Creates a confirmed email user. appMeta and userMeta are JSON objects as text. */
    public static UUID createUser(String email, String password, String userMetaJson) {
        String body = "{\"email\":\"" + email + "\",\"password\":\"" + password + "\",\"email_confirm\":true,\"user_metadata\":" + userMetaJson + "}";
        JsonNode res = send("POST", "/auth/v1/admin/users", SECRET_KEY, null, body, 200);
        return UUID.fromString(res.get("id").asString());
    }

    public static String signIn(String email, String password) {
        String body = "{\"email\":\"" + email + "\",\"password\":\"" + password + "\"}";
        return send("POST", "/auth/v1/token?grant_type=password", PUBLISHABLE_KEY, null, body, 200).get("access_token").asString();
    }

    public static void deleteUsers(Iterable<UUID> ids) {
        for (UUID id : ids) {
            exec("delete from auth.users where id = ?", id);
        }
    }

    public static JsonNode send(String method, String path, String apikey, String bearer, String body, int expectStatus) {
        HttpResponse<String> res = request(method, path, apikey, bearer, body);
        if (res.statusCode() != expectStatus) {
            throw new IllegalStateException(method + " " + path + " gave " + res.statusCode() + ": " + res.body());
        }
        return JSON.readTree(res.body());
    }

    /** apikey and bearer may be null. */
    public static HttpResponse<String> request(String method, String path, String apikey, String bearer, String body) {
        try {
            var b = HttpRequest.newBuilder(URI.create(API_URL + path))
                    .header("Content-Type", "application/json")
                    .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body));
            if (apikey != null) {
                b.header("apikey", apikey);
            }
            if (bearer != null) {
                b.header("Authorization", "Bearer " + bearer);
            }
            return HTTP.send(b.build(), HttpResponse.BodyHandlers.ofString());
        } catch (IOException | InterruptedException e) {
            throw new IllegalStateException("Cannot reach local Supabase at " + API_URL, e);
        }
    }

    // ---- tokens signed with the local project's real private key, for the cases GoTrue will not produce ----

    /** Claims a good token has. Tests change one thing at a time. */
    public static JWTClaimsSet.Builder goodClaims(UUID sub) {
        return new JWTClaimsSet.Builder()
                .issuer(issuer()).audience("authenticated").subject(sub.toString())
                .claim("role", "authenticated")
                .issueTime(Date.from(Instant.now()))
                .expirationTime(Date.from(Instant.now().plusSeconds(3600)));
    }

    public static String sign(JWTClaimsSet claims, JWSAlgorithm alg, JWSSigner signer, String kid) {
        try {
            var jwt = new SignedJWT(new JWSHeader.Builder(alg).keyID(kid).build(), claims);
            jwt.sign(signer);
            return jwt.serialize();
        } catch (JOSEException e) {
            throw new IllegalStateException(e);
        }
    }

    public static String signWithRealKey(JWTClaimsSet claims) {
        try {
            return sign(claims, JWSAlgorithm.ES256, new ECDSASigner(SIGNING_KEY), SIGNING_KEY.getKeyID());
        } catch (JOSEException e) {
            throw new IllegalStateException(e);
        }
    }
}
