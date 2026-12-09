package com.chatapp.chat;

import com.chatapp.chat.Api.SearchResult;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.ReentrantLock;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

/**
 * Search inside one chat (design A11): Postgres full-text on messages.search_vector, each word a prefix, newest first, only what the
 * caller's window holds, never erased or system messages, only the last 90 days, at most 1000 hits. One search per person at a time
 * (a second waits up to 2 s, then 504); a search running over 2 s is cut by Postgres (504). Secret chats do not exist on the server yet.
 * shortcut: the one-at-a-time lock lives in this process (one server instance, like OutboxPublisher).
 */
@Service
class SearchService {

    static final int MAX_QUERY = 200, MAX_WORDS = 10, MAX_WORD = 50, MAX_LIMIT = 50, CAP = 1000;
    private static final Pattern WORD = Pattern.compile("[\\p{L}\\p{N}]+");

    private final JdbcClient db;
    private final Members members;
    private final TransactionTemplate tx;
    private final AttachmentService attachments;
    private final MessageLinks links;
    private final ConcurrentHashMap<UUID, ReentrantLock> busy = new ConcurrentHashMap<>();

    SearchService(JdbcClient db, Members members, TransactionTemplate tx, AttachmentService attachments, MessageLinks links) {
        this.db = db;
        this.members = members;
        this.tx = tx;
        this.attachments = attachments;
        this.links = links;
    }

    /** "bug fi!" -> "bug:* & fi:*": everything but letters and digits is a space. Null when no word is left. */
    static String prefixQuery(String raw) {
        Matcher m = WORD.matcher(raw);
        StringBuilder q = new StringBuilder();
        int n = 0;
        while (m.find() && n < MAX_WORDS) {
            String w = m.group();
            q.append(n++ == 0 ? "" : " & ").append(w, 0, Math.min(w.length(), MAX_WORD)).append(":*");
        }
        return n == 0 ? null : q.toString();
    }

    SearchResult search(UUID me, UUID chat, String query, int limit, int offset) {
        String q = query == null || query.length() > MAX_QUERY ? null : prefixQuery(query);
        if (q == null || limit < 1 || limit > MAX_LIMIT || offset < 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalid_query");
        }
        if (!members.exists(chat, me)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        ReentrantLock lock = busy.computeIfAbsent(me, k -> new ReentrantLock());
        try {
            if (!lock.tryLock(2, TimeUnit.SECONDS)) {
                throw new ResponseStatusException(HttpStatus.GATEWAY_TIMEOUT, "search_busy");
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ResponseStatusException(HttpStatus.GATEWAY_TIMEOUT, "search_busy");
        }
        try {
            return tx.execute(s -> run(me, chat, q, limit, offset));
        } catch (DataAccessException e) {
            if (e.getMostSpecificCause() instanceof java.sql.SQLException sql && "57014".equals(sql.getSQLState())) { // query_canceled: statement_timeout
                throw new ResponseStatusException(HttpStatus.GATEWAY_TIMEOUT, "search_timeout");
            }
            throw e;
        } finally {
            lock.unlock();
        }
    }

    private SearchResult run(UUID me, UUID chat, String q, int limit, int offset) {
        db.sql("select set_config('statement_timeout', '2000', true)").query().singleValue();
        String where = " from public.messages x join public.conversation_members me on me.conversation_id = x.conversation_id and me.user_id = :me"
                + " where x.conversation_id = :c and x.deleted_at is null and x.kind <> 'system' and " + Members.sees("x.seq", "me")
                + " and x.created_at > now() - interval '90 days' and x.search_vector @@ to_tsquery('simple', :q)";
        int total = db.sql("select count(*) from (select 1" + where + " limit " + CAP + ") t").param("me", me).param("c", chat).param("q", q).query(Integer.class).single();
        List<Message> rows = offset >= CAP ? List.of() : db.sql("select x.*" + where + " order by x.created_at desc, x.seq desc limit :n offset :o")
                .param("me", me).param("c", chat).param("q", q).param("n", Math.min(limit, CAP - offset)).param("o", offset)
                .query(MessageService::message).list();
        return new SearchResult(links.fill(me, attachments.withFiles(rows)), total, offset + rows.size() < total);
    }
}
