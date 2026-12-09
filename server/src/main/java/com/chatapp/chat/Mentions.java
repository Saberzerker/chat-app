package com.chatapp.chat;

import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * @mentions. The server reads {@code @username} out of the text itself (a client cannot list someone who is not in the text), and keeps
 * a row only for people who are in the chat now, on the sender's side of the sandbox wall, and are not the sender; anything else is plain text. Call inside the message's transaction.
 * A mention in a forwarded copy does not count. shortcut: at most 20 per message; usernames are matched without case.
 */
@Component
class Mentions {

    static final int MAX = 20;
    /** Not glued to a word, an address or another @ ("a@b.com" is no mention); GitHub-style names: letters, digits, inner dashes. */
    private static final Pattern AT = Pattern.compile("(?<![\\w@.-])@([A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?)(?![\\w@-])");

    private final JdbcClient db;

    Mentions(JdbcClient db) {
        this.db = db;
    }

    static Set<String> names(String content) {
        Set<String> out = new LinkedHashSet<>();
        if (content != null) {
            Matcher m = AT.matcher(content);
            while (m.find() && out.size() < MAX) {
                out.add(m.group(1).toLowerCase(Locale.ROOT));
            }
        }
        return out;
    }

    /** Replaces the message's mentions with those in `content`. */
    void record(UUID chat, UUID message, UUID sender, String content) {
        db.sql("delete from public.message_mentions where message_id = :m").param("m", message).update();
        Set<String> names = names(content);
        if (names.isEmpty()) {
            return;
        }
        db.sql("""
                insert into public.message_mentions (message_id, user_id)
                select :m, p.id from public.profiles p
                join public.conversation_members cm on cm.user_id = p.id and cm.conversation_id = :c and cm.left_at_seq is null
                where lower(p.username) in (:names) and p.id <> :sender and private.same_sandbox(:sender, p.id)
                on conflict do nothing""")
                .param("m", message).param("c", chat).param("sender", sender).param("names", List.copyOf(names)).update();
    }

    void erase(UUID message) {
        db.sql("delete from public.message_mentions where message_id = :m").param("m", message).update();
    }
}
