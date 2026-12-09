package com.chatapp.auth;

import com.chatapp.sandbox.Sandboxes;
import com.chatapp.sandbox.Sandboxes.Box;
import java.util.Optional;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Deletes sandboxes: their chats and messages, their two Supabase accounts (with the profiles), then the sandbox itself. */
@Component
class DemoCleanup {

    private static final Logger log = LoggerFactory.getLogger(DemoCleanup.class);

    private final Sandboxes sandboxes;
    private final SupabaseAuth supabase;

    DemoCleanup(Sandboxes sandboxes, SupabaseAuth supabase) {
        this.sandboxes = sandboxes;
        this.supabase = supabase;
    }

    /** Every 15 minutes. A failure leaves the sandbox in place, and the next run tries again. */
    @Scheduled(initialDelayString = "${demo-cleanup-first-run:PT1M}", fixedDelayString = "PT15M")
    void deleteExpired() {
        try {
            for (Box box : sandboxes.expired()) {
                delete(box);
            }
        } catch (RuntimeException e) {
            log.warn("Demo cleanup stopped: {}", e.getClass().getSimpleName());
        }
    }

    /**
     * Logging out ends the demo for this browser; the last one out deletes the sandbox. Deleting goes on in the background,
     * and even the database gets only 2 seconds here, so logout is quick whatever is down.
     */
    void leave(String key) {
        var left = new CountDownLatch(1);
        Thread.startVirtualThread(() -> {
            Optional<Box> last = Optional.empty();
            try {
                last = sandboxes.leave(key);
            } catch (RuntimeException e) {
                log.warn("Logout could not end the demo sandbox: {}", e.getClass().getSimpleName());
            } finally {
                left.countDown();
            }
            last.ifPresent(this::delete);
        });
        try {
            left.await(2, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    /** Best effort and in the one safe order (chats point at profiles, profiles at accounts); never throws. */
    void delete(Box box) {
        try {
            sandboxes.deleteChats(box.id());
            supabase.deleteAccount(box.aliceId().toString());
            supabase.deleteAccount(box.bobId().toString());
            sandboxes.deleteRow(box.id());
        } catch (SupabaseAuth.Failure | RuntimeException e) {
            log.warn("Could not delete a demo sandbox yet; the next cleanup retries ({})", e.getClass().getSimpleName());
        }
    }
}
