package com.chatapp.sandbox;

import com.chatapp.config.AppProperties;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * The database side of demo sandboxes: who may enter one (cookie key, share token), making one with its limits,
 * its sample chat, and what is left to delete. Cookie keys and share tokens are random 256-bit values; only their
 * sha-256 is stored. Nothing here talks to Supabase (see auth/DemoLogin and auth/DemoCleanup).
 */
@Service
public class Sandboxes {

    /** A sandbox and its two Supabase accounts. */
    public record Box(UUID id, UUID aliceId, UUID bobId) {}

    /** Too many new sandboxes from one address: 429. */
    public static class RateLimited extends RuntimeException {
        private final int retryAfterSeconds;

        RateLimited(int retryAfterSeconds) {
            super("Too many sandboxes from this address");
            this.retryAfterSeconds = retryAfterSeconds;
        }

        public int retryAfterSeconds() {
            return retryAfterSeconds;
        }
    }

    /** The server already holds the most sandboxes it allows: 503. */
    public static class Full extends RuntimeException {
        Full() {
            super("Too many sandboxes");
        }
    }

    public static final int PER_IP_PER_HOUR = 20;
    public static final int PER_MINUTE_ALL = 30;
    public static final int PER_HOUR_ALL = 300;
    public static final int MAX_TOTAL = 500;
    static final int IDLE_HOURS = 24;
    /** The shape of a cookie key and a share token: 32 random bytes, base64url. */
    private static final Pattern SECRET = Pattern.compile("[A-Za-z0-9_-]{43}");
    private static final long LOCK = 748201L;
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final List<String[]> SAMPLES = List.of(
            new String[] {"a", "Hi Bob! Welcome to the chat demo."},
            new String[] {"b", "Hey Alice! Good to see you here."},
            new String[] {"a", "Messages arrive live, so try sending one."},
            new String[] {"b", "I will see it straight away, and I can answer from my side."},
            new String[] {"a", "To watch it happen, share this sandbox and open the link in a private window as Bob."},
            new String[] {"b", "Have fun, and thanks for stopping by!"});

    /** The demo's repo room: this app's own public repo, so its Overview, Files, pull requests and issues have something to show. */
    private static final String[] DEMO_REPO = {"Saberzerker", "chat-app"};
    private static final List<String[]> ROOM_SAMPLES = List.of(
            new String[] {"a", "This room is about the chat app's own repo. Open the tabs above to browse its files, pull requests and issues."},
            new String[] {"b", "Nice. Links get a card too: https://github.com/Saberzerker/chat-app"},
            new String[] {"a", "Messages can use **bold**, *italic*, ~~strike~~, `inline code` and code blocks:\n```java\nrecord Message(String text) {}\n```"},
            new String[] {"b", "Try replying to a message, or start a thread from its menu."});

    private final JdbcClient db;
    private final byte[] ipKey;

    Sandboxes(JdbcClient db, AppProperties props) {
        this.db = db;
        this.ipKey = props.supabaseSecretKey().getBytes(StandardCharsets.UTF_8);
    }

    public static boolean wellFormed(String secret) {
        return secret != null && SECRET.matcher(secret).matches();
    }

    public static String randomSecret() {
        byte[] b = new byte[32];
        RANDOM.nextBytes(b);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(b);
    }

    private static String hash(String secret) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(secret.getBytes(StandardCharsets.UTF_8)));
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    /** A keyed hash, so the stored value cannot be turned back into an address by trying all of them. */
    private String ipHash(String ip) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(ipKey, "HmacSHA256"));
            return HexFormat.of().formatHex(mac.doFinal(ip.getBytes(StandardCharsets.UTF_8)));
        } catch (java.security.GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    private static Box box(java.sql.ResultSet rs, int i) throws java.sql.SQLException {
        return new Box(rs.getObject("id", UUID.class), rs.getObject("alice_id", UUID.class), rs.getObject("bob_id", UUID.class));
    }

    public Optional<Box> byKey(String key) {
        if (!wellFormed(key)) {
            return Optional.empty();
        }
        return db.sql("""
                select s.id, s.alice_id, s.bob_id from public.demo_sandboxes s
                join public.demo_sandbox_keys k on k.sandbox_id = s.id where k.key_hash = :h""")
                .param("h", hash(key)).query(Sandboxes::box).optional();
    }

    /** A browser let into a sandbox by a share link, and the key for its cookie. */
    public record Joined(Box box, String key) {}

    /**
     * Lets one more browser into the sandbox the link points at; a browser that already holds a key to it keeps that key.
     * Empty when the link is wrong or everyone has left. Locks the sandbox, so it cannot end half-way (see leave).
     */
    @Transactional
    public Optional<Joined> join(String token, String cookieKey) {
        if (!wellFormed(token)) {
            return Optional.empty();
        }
        Optional<Box> box = db.sql("""
                select s.id, s.alice_id, s.bob_id from public.demo_sandboxes s
                where s.share_token_hash = :h and exists (select 1 from public.demo_sandbox_keys k where k.sandbox_id = s.id)
                for update of s""").param("h", hash(token)).query(Sandboxes::box).optional();
        return box.map(b -> new Joined(b, byKey(cookieKey).filter(b::equals).isPresent() ? cookieKey : addKey(b.id(), randomSecret())));
    }

    /**
     * This browser is done with its sandbox: its key stops working. The last one out also ends the share link, and gets the
     * sandbox back to delete. From then on nobody can enter it, and cleanup treats it as expired.
     */
    @Transactional
    public Optional<Box> leave(String key) {
        if (!wellFormed(key)) {
            return Optional.empty();
        }
        Optional<Box> box = db.sql("""
                select s.id, s.alice_id, s.bob_id from public.demo_sandboxes s
                where s.id = (select sandbox_id from public.demo_sandbox_keys where key_hash = :h) for update""")
                .param("h", hash(key)).query(Sandboxes::box).optional();
        if (box.isEmpty() || db.sql("delete from public.demo_sandbox_keys where key_hash = :h").param("h", hash(key)).update() == 0) {
            return Optional.empty();
        }
        int ended = db.sql("""
                update public.demo_sandboxes set share_token_hash = null
                where id = :s and not exists (select 1 from public.demo_sandbox_keys where sandbox_id = :s)""")
                .param("s", box.get().id()).update();
        return ended == 1 ? box : Optional.empty();
    }

    private String addKey(UUID sandbox, String key) {
        db.sql("insert into public.demo_sandbox_keys (key_hash, sandbox_id) values (:h, :s)").param("h", hash(key)).param("s", sandbox).update();
        return key;
    }

    public void touch(UUID sandbox) {
        db.sql("update public.demo_sandboxes set last_used_at = now() where id = :s").param("s", sandbox).update();
    }

    /**
     * Records a new sandbox (no accounts yet) with this browser's key, so that it never looks abandoned, unless this address made 20 in the last hour or 500 exist. One at a time,
     * so a rush of requests cannot go past the limits.
     */
    @Transactional
    public Box open(String ip, String key) {
        db.sql("select 1 from (select pg_advisory_xact_lock(:k)) t").param("k", LOCK).query(Integer.class).single();
        if (db.sql("select count(*) from public.demo_sandboxes").query(Long.class).single() >= MAX_TOTAL) {
            throw new Full();
        }
        db.sql("delete from public.demo_sandbox_starts where created_at < now() - interval '1 hour'").update();
        // Every address together, from demo_sandbox_starts (it survives logout, unlike the live rows); a made-up X-Real-IP cannot dodge it.
        var all = db.sql("""
                select count(*) filter (where created_at > now() - interval '1 minute') as minute,
                       count(*) as hour,
                       coalesce(ceil(extract(epoch from min(created_at) filter (where created_at > now() - interval '1 minute') + interval '1 minute' - now())), 60)::int as minute_wait,
                       coalesce(ceil(extract(epoch from min(created_at) + interval '1 hour' - now())), 60)::int as hour_wait
                from public.demo_sandbox_starts""")
                .query((rs, i) -> new long[] {rs.getLong("minute"), rs.getLong("hour"), rs.getInt("minute_wait"), rs.getInt("hour_wait")}).single();
        if (all[0] >= PER_MINUTE_ALL || all[1] >= PER_HOUR_ALL) {
            throw new RateLimited((int) Math.max(1, all[0] >= PER_MINUTE_ALL ? all[2] : all[3]));
        }
        String h = ipHash(ip);
        var recent = db.sql("""
                select count(*) as n, coalesce(greatest(1, ceil(extract(epoch from min(created_at) + interval '1 hour' - now()))), 60)::int as wait
                from public.demo_sandbox_starts where ip_hash = :h and created_at > now() - interval '1 hour'""")
                .param("h", h).query((rs, i) -> new long[] {rs.getLong("n"), rs.getInt("wait")}).single();
        if (recent[0] >= PER_IP_PER_HOUR) {
            throw new RateLimited((int) recent[1]);
        }
        UUID id = UUID.randomUUID();
        Box box = new Box(id, UUID.randomUUID(), UUID.randomUUID());
        db.sql("insert into public.demo_sandbox_starts (sandbox_id, ip_hash) values (:id, :h)").param("id", id).param("h", h).update();
        db.sql("insert into public.demo_sandboxes (id, alice_id, bob_id) values (:id, :a, :b)")
                .param("id", id).param("a", box.aliceId()).param("b", box.bobId()).update();
        addKey(id, key);
        return box;
    }

    /** A sandbox that could not be made does not count towards its address's limit (Supabase trouble is not the visitor's doing). */
    public void uncount(UUID sandbox) {
        db.sql("delete from public.demo_sandbox_starts where sandbox_id = :s").param("s", sandbox).update();
    }

    /** After both accounts exist in Supabase: their profiles (hidden usernames, standard names) and the sample chat. */
    @Transactional
    public void populate(Box box) {
        String tag = box.id().toString().replace("-", "");
        db.sql("""
                insert into public.profiles (id, username, display_name, sandbox_id)
                values (:a, :ua, 'Alice', :s), (:b, :ub, 'Bob', :s)""")
                .param("a", box.aliceId()).param("ua", "sb-" + tag + "-a")
                .param("b", box.bobId()).param("ub", "sb-" + tag + "-b").param("s", box.id()).update();
        String key = box.aliceId().compareTo(box.bobId()) < 0 ? box.aliceId() + ":" + box.bobId() : box.bobId() + ":" + box.aliceId();
        UUID chat = db.sql("""
                insert into public.conversations (type, direct_key, created_by, last_seq, last_message_at)
                values ('direct', :key, :a, :n, :last) returning id""")
                .param("key", key).param("a", box.aliceId()).param("n", SAMPLES.size())
                .param("last", Timestamp.from(at(SAMPLES.size()))).query(UUID.class).single();
        db.sql("insert into public.conversation_members (conversation_id, user_id) values (:c, :a), (:c, :b)")
                .param("c", chat).param("a", box.aliceId()).param("b", box.bobId()).update();
        post(box, chat, SAMPLES);

        // shortcut: every demo room is checked for repo activity like a real one (more GitHub calls per demo); fine while demos are few.
        UUID room = db.sql("""
                insert into public.conversations (type, name, created_by, last_seq, last_message_at)
                values ('repo', :n, :a, :seq, :last) returning id""")
                .param("n", DEMO_REPO[0] + "/" + DEMO_REPO[1]).param("a", box.aliceId()).param("seq", ROOM_SAMPLES.size())
                .param("last", Timestamp.from(at(ROOM_SAMPLES.size()))).query(UUID.class).single();
        db.sql("insert into public.conversation_members (conversation_id, user_id, role) values (:c, :a, 'admin'), (:c, :b, 'member')")
                .param("c", room).param("a", box.aliceId()).param("b", box.bobId()).update();
        db.sql("insert into public.repo_rooms (conversation_id, repo_owner, repo_name, last_checked_at) values (:c, :o, :r, now())")
                .param("c", room).param("o", DEMO_REPO[0]).param("r", DEMO_REPO[1]).update();
        post(box, room, ROOM_SAMPLES);
    }

    private void post(Box box, UUID chat, List<String[]> samples) {
        for (int i = 0; i < samples.size(); i++) {
            db.sql("""
                    insert into public.messages (conversation_id, sender_id, seq, client_id, content, created_at)
                    values (:c, :s, :seq, gen_random_uuid(), :text, :at)""")
                    .param("c", chat).param("s", samples.get(i)[0].equals("a") ? box.aliceId() : box.bobId()).param("seq", i + 1)
                    .param("text", samples.get(i)[1]).param("at", Timestamp.from(at(i + 1))).update();
        }
    }

    /** Sample i was sent a few minutes before the one after it, all within the last hour. */
    private static Instant at(int i) {
        return Instant.now().minus(1, ChronoUnit.HOURS).plus(i * 9L, ChronoUnit.MINUTES);
    }

    /** A new share token for the caller's sandbox (the old one stops working). 403 for anyone who is not in a sandbox. */
    public String share(UUID user) {
        UUID sandbox = db.sql("select sandbox_id from public.profiles where id = :u").param("u", user)
                .query(UUID.class).optional().orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN, "Not a demo account"));
        String token = randomSecret();
        int shared = db.sql("""
                update public.demo_sandboxes set share_token_hash = :h
                where id = :s and exists (select 1 from public.demo_sandbox_keys where sandbox_id = :s)""")
                .param("h", hash(token)).param("s", sandbox).update();
        if (shared == 0) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "This demo has ended");
        }
        return token;
    }

    /** Sandboxes with no login and no message for 24 hours, or that everyone has logged out of; at most 100 at a time. */
    public List<Box> expired() {
        return db.sql("""
                select s.id, s.alice_id, s.bob_id from public.demo_sandboxes s
                where not exists (select 1 from public.demo_sandbox_keys k where k.sandbox_id = s.id)
                   or (s.last_used_at < now() - make_interval(hours => :h)
                       and not exists (select 1 from public.messages m join public.profiles p on p.id = m.sender_id
                                       where p.sandbox_id = s.id and m.created_at > now() - make_interval(hours => :h)))
                order by s.last_used_at limit 100""")
                .param("h", IDLE_HOURS).query(Sandboxes::box).list();
    }

    /** Every chat and message of the sandbox. Must come before its accounts go: chats point at profiles. */
    public void deleteChats(UUID sandbox) {
        db.sql("""
                delete from public.conversations where created_by in (select id from public.profiles where sandbox_id = :s)
                   or id in (select conversation_id from public.conversation_members m
                             join public.profiles p on p.id = m.user_id where p.sandbox_id = :s)""")
                .param("s", sandbox).update();
    }

    /** Last step: the sandbox row, with its keys and (if the accounts are already gone) nothing else left. */
    public void deleteRow(UUID sandbox) {
        db.sql("delete from public.demo_sandboxes where id = :s").param("s", sandbox).update();
    }
}
