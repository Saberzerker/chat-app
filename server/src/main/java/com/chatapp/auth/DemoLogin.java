package com.chatapp.auth;

import com.chatapp.config.AppProperties;
import java.util.Map;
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
 * Logs a visitor in as Alice or Bob with no password: the secret key asks Supabase's admin API for a one-time
 * login link (no email is sent) and the server uses it at once. Normal cost: 2 Supabase calls.
 *
 * Supabase keeps ONE login token per account, so two people logging in as Alice at the same moment would cancel
 * each other's. Logins for the same account therefore go one at a time here (this is one server; with several
 * servers a lost token is simply retried). Whatever strangers do to the shared accounts through Supabase's own API
 * (change the email, the password, log out everywhere) cannot misdirect a login: the session is only accepted
 * if Supabase says it belongs to the fixed account id.
 */
@Component
class DemoLogin {

    private static final Logger log = LoggerFactory.getLogger(DemoLogin.class);
    private static final Map<String, UUID> IDS = Map.of("alice", DemoData.ALICE, "bob", DemoData.BOB);
    private static final int TRIES = 3;
    private static final long WAIT_SECONDS = 10;
    /** Most demo logins in progress or waiting at once; more get 503, so a flood cannot fill Tomcat's threads. */
    private static final int MAX_BUSY = 10;

    private final SupabaseAuth supabase;
    private final DemoData data;
    private final String domain;
    private final Map<String, ReentrantLock> turn = Map.of("alice", new ReentrantLock(), "bob", new ReentrantLock());
    private final Semaphore busy = new Semaphore(MAX_BUSY);
    private final ReentrantLock setup = new ReentrantLock();
    /** True once both accounts are known to exist in Supabase; reset whenever something looks wrong. */
    private volatile boolean accountsKnown;

    DemoLogin(SupabaseAuth supabase, DemoData data, AppProperties props) {
        this.supabase = supabase;
        this.data = data;
        this.domain = props.demoEmailDomain();
    }

    static boolean isDemoName(String name) {
        return name != null && IDS.containsKey(name);
    }

    /** name must pass isDemoName. Any failure means "try again later". */
    Session login(String name) throws SupabaseAuth.Failure {
        if (!busy.tryAcquire()) {
            throw new SupabaseAuth.Failure("Demo login is busy", false);
        }
        try {
            return loginInTurn(name);
        } finally {
            busy.release();
        }
    }

    private Session loginInTurn(String name) throws SupabaseAuth.Failure {
        ReentrantLock mine = turn.get(name);
        try {
            if (!mine.tryLock(WAIT_SECONDS, TimeUnit.SECONDS)) {
                throw new SupabaseAuth.Failure("Demo login is busy", false);
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new SupabaseAuth.Failure("Interrupted", false);
        }
        try {
            return loginWhileHoldingTurn(name, IDS.get(name).toString(), name + "@" + domain);
        } catch (DataAccessException e) {
            log.warn("Demo login: database problem: {}", e.getClass().getSimpleName());
            throw new SupabaseAuth.Failure("Database unavailable", false);
        } finally {
            mine.unlock();
        }
    }

    private Session loginWhileHoldingTurn(String name, String id, String email) throws SupabaseAuth.Failure {
        for (int attempt = 0; attempt < TRIES; attempt++) {
            if (!accountsKnown) {
                ensureAccounts();
            }
            SupabaseAuth.Link link = supabase.generateLink(email);
            if (!link.userId().equals(id)) {
                // The account was deleted, or its email was moved: Supabase made a new account for this address. Undo that, then repair.
                removeStray(link);
                accountsKnown = false;
                continue;
            }
            data.ensure();
            try {
                return supabase.verifyLink(link.hashedToken(), id);
            } catch (SupabaseAuth.Failure f) {
                if (!"otp_expired".equals(f.code())) {
                    throw f;
                }
                // Someone else's request replaced our one-time token; ask again.
            }
        }
        log.warn("Demo login for {} did not settle after {} tries", name, TRIES);
        throw new SupabaseAuth.Failure("Demo login did not settle", false);
    }

    /** Both accounts, with their fixed ids and addresses, made or put back. Once at a time. */
    private void ensureAccounts() throws SupabaseAuth.Failure {
        setup.lock();
        try {
            for (var e : IDS.entrySet()) {
                String id = e.getValue().toString();
                String email = e.getKey() + "@" + domain;
                if (!supabase.repairAccount(id, email)) {
                    supabase.createAccount(id, email);
                    log.info("Demo account {} created", e.getKey());
                }
            }
            accountsKnown = true;
        } finally {
            setup.unlock();
        }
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
        log.info("Demo login: removed a stray account made for the demo address");
    }
}
