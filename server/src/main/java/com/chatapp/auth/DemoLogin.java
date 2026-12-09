package com.chatapp.auth;

import com.chatapp.config.AppProperties;
import com.chatapp.sandbox.Sandboxes;
import com.chatapp.sandbox.Sandboxes.Box;
import java.util.UUID;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.ReentrantLock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

/**
 * Logs a visitor in as Alice or Bob of a private demo sandbox, with no password: the secret key asks Supabase's admin
 * API for a one-time login link (no email is sent) and the server uses it at once. A browser with a valid sandbox
 * cookie enters its own sandbox (2 Supabase calls); one without makes a new sandbox first (2 more calls to make the
 * accounts), unless the address or the server is over its limits.
 *
 * Supabase keeps ONE login token per account, so two logins for the same account at the same moment would cancel
 * each other's; they go one at a time here (several servers would simply retry a lost token). Whatever a visitor does
 * to their account through Supabase's own API (change the email, log out everywhere) cannot misdirect a login: the
 * session is only accepted if Supabase says it belongs to the sandbox's own account id.
 */
@Component
class DemoLogin {

    /** The session, and the sandbox key for this browser's cookie. */
    record Entered(Session session, String key) {}

    private static final Logger log = LoggerFactory.getLogger(DemoLogin.class);
    private static final int TRIES = 3;
    private static final long WAIT_SECONDS = 10;
    /** Most demo logins in progress or waiting at once; more get 503, so a flood cannot fill Tomcat's threads. */
    private static final int MAX_BUSY = 10;

    private final SupabaseAuth supabase;
    private final Sandboxes sandboxes;
    private final DemoCleanup cleanup;
    private final String domain;
    /** Accounts share these locks by hash, so memory stays fixed; sharing one only means a slightly longer wait. */
    private final ReentrantLock[] turns = new ReentrantLock[64];
    private final Semaphore busy = new Semaphore(MAX_BUSY);

    DemoLogin(SupabaseAuth supabase, Sandboxes sandboxes, DemoCleanup cleanup, AppProperties props) {
        this.supabase = supabase;
        this.sandboxes = sandboxes;
        this.cleanup = cleanup;
        this.domain = props.demoEmailDomain();
        for (int i = 0; i < turns.length; i++) {
            turns[i] = new ReentrantLock();
        }
    }

    static boolean isDemoName(String name) {
        return "alice".equals(name) || "bob".equals(name);
    }

    /** This browser's own sandbox (by cookie key), or a new one. name must pass isDemoName. Any failure means "try again later". */
    Entered login(String name, String cookieKey, String ip) throws SupabaseAuth.Failure {
        return guarded(() -> {
            Box box = sandboxes.byKey(cookieKey).orElse(null);
            if (box != null) {
                return enter(box, name, cookieKey, false);
            }
            String key = Sandboxes.randomSecret();
            return enter(create(ip, key), name, key, true);
        });
    }

    /** Joins the sandbox a share link points at. Empty when the link is wrong or its sandbox has ended. */
    java.util.Optional<Entered> join(String token, String name, String cookieKey) throws SupabaseAuth.Failure {
        return java.util.Optional.ofNullable(guarded(() -> {
            var in = sandboxes.join(token, cookieKey).orElse(null);
            return in == null ? null : enter(in.box(), name, in.key(), false);
        }));
    }

    private interface Work {
        Entered run() throws SupabaseAuth.Failure;
    }

    private Entered guarded(Work work) throws SupabaseAuth.Failure {
        if (!busy.tryAcquire()) {
            throw new SupabaseAuth.Failure("Demo login is busy", false);
        }
        try {
            return work.run();
        } catch (DataAccessException e) {
            log.warn("Demo login: database problem: {}", e.getClass().getSimpleName());
            throw new SupabaseAuth.Failure("Database unavailable", false);
        } finally {
            busy.release();
        }
    }

    /** Logs in as name inside the sandbox; a sandbox made just now is deleted again if that fails, so nothing is left over. */
    private Entered enter(Box box, String name, String key, boolean fresh) throws SupabaseAuth.Failure {
        try {
            UUID id = name.equals("alice") ? box.aliceId() : box.bobId();
            Session s = loginInTurn(id);
            sandboxes.touch(box.id());
            return new Entered(s, key);
        } catch (SupabaseAuth.Failure | RuntimeException e) {
            if (fresh) {
                cleanup.delete(box);
                sandboxes.uncount(box.id());
            }
            throw e;
        }
    }

    /** Records the sandbox (limits are checked there), then makes its two accounts, profiles and sample chat. */
    private Box create(String ip, String key) throws SupabaseAuth.Failure {
        Box box = sandboxes.open(ip, key);
        try {
            supabase.createAccount(box.aliceId().toString(), email(box.aliceId()), box.id().toString());
            supabase.createAccount(box.bobId().toString(), email(box.bobId()), box.id().toString());
            sandboxes.populate(box);
            return box;
        } catch (SupabaseAuth.Failure | RuntimeException e) {
            cleanup.delete(box);
            sandboxes.uncount(box.id());
            throw e;
        }
    }

    private String email(UUID account) {
        return account + "@" + domain;
    }

    private Session loginInTurn(UUID id) throws SupabaseAuth.Failure {
        ReentrantLock mine = turns[Math.floorMod(id.hashCode(), turns.length)];
        try {
            if (!mine.tryLock(WAIT_SECONDS, TimeUnit.SECONDS)) {
                throw new SupabaseAuth.Failure("Demo login is busy", false);
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new SupabaseAuth.Failure("Interrupted", false);
        }
        try {
            return loginWhileHoldingTurn(id);
        } finally {
            mine.unlock();
        }
    }

    private Session loginWhileHoldingTurn(UUID id) throws SupabaseAuth.Failure {
        for (int attempt = 0; attempt < TRIES; attempt++) {
            SupabaseAuth.Link link = supabase.generateLink(email(id));
            if (!link.userId().equals(id.toString())) {
                // The email was moved away from the account: Supabase made a new account for this address. Undo that, put the email back.
                removeStray(link);
                if (!supabase.repairAccount(id.toString(), email(id))) {
                    throw new SupabaseAuth.Failure("The sandbox account is gone", false);
                }
                continue;
            }
            try {
                return supabase.verifyLink(link.hashedToken(), id.toString());
            } catch (SupabaseAuth.Failure f) {
                if (!"otp_expired".equals(f.code())) {
                    throw f;
                }
                // Someone else's request replaced our one-time token; ask again.
            }
        }
        log.warn("Demo login did not settle after {} tries", TRIES);
        throw new SupabaseAuth.Failure("Demo login did not settle", false);
    }

    /**
     * Deletes the account Supabase made by itself for our address, but only if it is plainly that: an email-only
     * account that has never logged in. Anything else is somebody's real account, and we stop instead.
     */
    private void removeStray(SupabaseAuth.Link link) throws SupabaseAuth.Failure {
        JsonNode user = link.user();
        boolean emailOnly = user.path("app_metadata").path("providers").size() == 1
                && "email".equals(user.path("app_metadata").path("providers").path(0).asString(""));
        boolean neverUsed = user.path("last_sign_in_at").isMissingNode() || user.path("last_sign_in_at").isNull();
        if (!emailOnly || !neverUsed) {
            throw new SupabaseAuth.Failure("The demo address belongs to another account", false);
        }
        supabase.deleteAccount(link.userId());
        log.info("Demo login: removed a stray account made for a demo address");
    }
}
