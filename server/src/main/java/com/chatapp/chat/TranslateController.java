package com.chatapp.chat;

import com.chatapp.translate.Translator;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Matcher;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * The one-off "Translate" button. Same visibility as reading messages (Members.sees); system, deleted and secret-chat
 * messages are 404. Code blocks (``` fences) are kept as written. 503 translation_unavailable when the service is off or fails.
 */
@RestController
class TranslateController {

    static final int PER_MINUTE = 30;

    record TranslateRequest(@NotNull @Pattern(regexp = "en|ar|hi|fr|ja") String target) {}

    record Translation(UUID messageId, String target, String text) {}

    private final JdbcClient db;
    private final Translator translator;
    // shortcut: in-memory and per server, cleared when it grows past 5000; move to a table if translations get heavy use
    private final Map<String, String> cache = new ConcurrentHashMap<>();
    private final Map<UUID, long[]> budget = new ConcurrentHashMap<>();

    TranslateController(JdbcClient db, Translator translator) {
        this.db = db;
        this.translator = translator;
    }

    @PostMapping("/api/v1/conversations/{chatId}/messages/{messageId}/translate")
    ResponseEntity<?> translate(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID chatId, @PathVariable UUID messageId,
            @Valid @RequestBody TranslateRequest body) {
        UUID me = UUID.fromString(jwt.getSubject());
        String content = db.sql("select x.content from public.messages x join public.conversations c on c.id = x.conversation_id"
                        + " join public.conversation_members me on me.conversation_id = x.conversation_id and me.user_id = :me"
                        + " where x.id = :id and x.conversation_id = :c and x.kind <> 'system' and x.deleted_at is null"
                        + " and x.content is not null and c.type <> 'secret' and " + Members.sees("x.seq", "me"))
                .param("me", me).param("id", messageId).param("c", chatId).query(String.class).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        // the content is part of the key, so an edit is translated afresh
        String key = messageId + "|" + body.target() + "|" + content;
        String text = cache.get(key);
        if (text == null) {
            if (!translator.on()) {
                return unavailable();
            }
            charge(me);
            try {
                text = translateKeepingCode(content, body.target());
            } catch (Translator.Unavailable e) {
                return unavailable();
            }
            if (cache.size() > 5000) {
                cache.clear();
            }
            cache.put(key, text);
        }
        return ResponseEntity.ok(new Translation(messageId, body.target(), text));
    }

    private static final java.util.regex.Pattern EDGES = java.util.regex.Pattern.compile("^(\\s*)(.*?)(\\s*)$", java.util.regex.Pattern.DOTALL);

    /** Only the text between ``` fences is sent; fenced code goes back exactly as written, with the spaces around each part. */
    String translateKeepingCode(String content, String target) {
        String[] parts = content.split("```", -1);
        StringBuilder out = new StringBuilder();
        for (int i = 0; i < parts.length; i++) {
            if (i > 0) {
                out.append("```");
            }
            Matcher m = EDGES.matcher(parts[i]);
            if (i % 2 == 1 || !m.matches() || m.group(2).isEmpty()) { // odd parts are code, also after an unclosed fence
                out.append(parts[i]);
            } else {
                out.append(m.group(1)).append(translator.translate(m.group(2), target)).append(m.group(3));
            }
        }
        return out.toString();
    }

    /** Same per-minute window as RepoService.charge: 429 once a person has caused PER_MINUTE calls this minute. */
    private void charge(UUID user) {
        long minute = System.currentTimeMillis() / 60_000;
        long[] w = budget.compute(user, (k, v) -> v == null || v[0] != minute ? new long[] {minute, 1} : new long[] {minute, v[1] + 1});
        if (w[1] > PER_MINUTE) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Too many translations, try again in a minute");
        }
        if (budget.size() > 10_000) {
            budget.values().removeIf(v -> v[0] != minute);
        }
    }

    private static ResponseEntity<Map<String, String>> unavailable() {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(Map.of("error", "translation_unavailable"));
    }
}
