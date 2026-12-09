package com.chatapp.chat;

import com.chatapp.chat.Api.Page;
import com.chatapp.chat.Api.Sent;
import com.chatapp.hotcache.HotCache;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

@Service
class MessageService {

    static final int PAGE_SIZE = 50;
    /** Counted in characters (an emoji is one). */
    static final int MAX_TEXT = 4000;
    private static final Logger log = LoggerFactory.getLogger(MessageService.class);
    private static final String COLUMNS = "id, conversation_id, sender_id, seq, client_id, kind, content, created_at, edited_at, deleted_at, changed_seq, reply_to_id, thread_root_id, forwarded_from_user_id, forwarded_from_conversation_id";

    private final JdbcClient db;
    private final Members members;
    private final TransactionTemplate tx;
    private final ApplicationEventPublisher events;
    private final AttachmentService attachments;
    private final MessageLinks links;
    private final Mentions mentions;
    private final HotCache cache;
    private final JsonMapper json;

    MessageService(JdbcClient db, Members members, TransactionTemplate tx, ApplicationEventPublisher events, AttachmentService attachments, MessageLinks links, Mentions mentions,
            HotCache cache, JsonMapper json) {
        this.cache = cache;
        this.json = json;
        this.mentions = mentions;
        this.links = links;
        this.attachments = attachments;
        this.db = db;
        this.members = members;
        this.tx = tx;
        this.events = events;
    }

    /**
     * Saves a text message. In one transaction: lock the chat row (so senders in this chat go one at a time), return the
     * original if this client_id was already saved, else take the next seq and insert. A rolled-back transaction gives its
     * seq back, so numbers have no gaps.
     */
    Sent send(UUID me, UUID conversationId, UUID clientId, String content) {
        return send(me, conversationId, clientId, content, List.of(), null);
    }

    /** replyTo: the message being quoted (same chat, in the sender's window, not a system message), else 400 invalid_reply. */
    Sent send(UUID me, UUID conversationId, UUID clientId, String content, List<UUID> fileIds, UUID replyTo) {
        List<UUID> files = fileIds == null ? List.of() : fileIds;
        if (!files.isEmpty()) {
            if (files.size() > AttachmentService.MAX_PER_MESSAGE || files.contains(null) || files.stream().distinct().count() != files.size()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalid_attachment");
            }
            if (!members.exists(conversationId, me)) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND);
            }
            // A retry of a saved message must not look at its files again (they belong to it now).
            boolean saved = db.sql("select exists (select 1 from public.messages where sender_id = :u and client_id = :id)").param("u", me).param("id", clientId).query(Boolean.class).single();
            if (!saved) {
                attachments.verify(me, files);
            }
        }
        Sent sent;
        try {
            sent = tx.execute(status -> saveInTransaction(me, conversationId, clientId, content, files, replyTo));
        } catch (DuplicateKeyException e) {
            // Two sends of one client_id into different chats raced; the loser's seq was rolled back.
            throw clientIdUsedElsewhere();
        }
        if (sent.created()) {
            publish(new MessageCreated(sent.message(), sent.memberIds()));
        }
        return new Sent(links.fill(me, sent.message()), sent.created(), sent.memberIds());
    }

    private Sent saveInTransaction(UUID me, UUID chat, UUID clientId, String content, List<UUID> files, UUID replyTo) {
        members.lock(chat, me).active();
        Optional<Message> existing = db.sql("select " + COLUMNS + " from public.messages where sender_id = :u and client_id = :id")
                .param("u", me).param("id", clientId).query(MessageService::message).optional();
        if (existing.isPresent()) {
            if (existing.get().conversationId().equals(chat)) {
                return new Sent(attachments.withFiles(existing.get()), false, List.of());
            }
            throw clientIdUsedElsewhere();
        }
        UUID[] reply = replyTo == null ? new UUID[2] : parentOf(chat, me, replyTo);
        Message saved = append(chat, me, clientId, files.isEmpty() ? "text" : "media", content, reply[0], reply[1], null, null);
        if (!files.isEmpty()) {
            attachments.claim(saved.id(), me, files);
            saved = attachments.withFiles(saved);
        }
        mentions.record(chat, saved.id(), me, content);
        return new Sent(saved, true, members.recipients(chat, saved.seq()));
    }

    /** {reply_to_id, thread_root_id} for a reply to {@code parent}; the caller holds the lock. The thread root is the parent's root, or the parent itself. */
    private UUID[] parentOf(UUID chat, UUID me, UUID parent) {
        return db.sql("select x.id, coalesce(x.thread_root_id, x.id) from public.messages x join public.conversation_members me"
                        + " on me.conversation_id = x.conversation_id and me.user_id = :me where x.id = :p and x.conversation_id = :c and x.kind <> 'system' and "
                        + Members.sees("x.seq", "me"))
                .param("me", me).param("p", parent).param("c", chat)
                .query((rs, i) -> new UUID[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class)}).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalid_reply"));
    }

    /** Takes the next seq and saves. The caller holds the conversation lock (Members.lock), so seqs have no gaps or repeats. */
    Message append(UUID chat, UUID sender, UUID clientId, String kind, String content) {
        return append(chat, sender, clientId, kind, content, null, null, null, null);
    }

    Message append(UUID chat, UUID sender, UUID clientId, String kind, String content, UUID replyTo, UUID root, UUID fromUser, UUID fromChat) {
        long seq = db.sql("update public.conversations set last_seq = last_seq + 1, last_message_at = clock_timestamp() where id = :c returning last_seq")
                .param("c", chat).query(Long.class).single();
        // A newer message brings a chat back for whoever deleted it (Members.sees still hides what they cleared). Not for people who left.
        db.sql("update public.conversation_members set hidden_at = null where conversation_id = :c and hidden_at is not null and left_at_seq is null")
                .param("c", chat).update();
        return db.sql("""
                insert into public.messages (conversation_id, sender_id, seq, client_id, kind, content, created_at,
                    reply_to_id, thread_root_id, forwarded_from_user_id, forwarded_from_conversation_id)
                values (:c, :u, :seq, :id, :kind, :content, clock_timestamp(), :reply, :root, :fu, :fc) returning """ + " " + COLUMNS)
                .param("reply", replyTo).param("root", root).param("fu", fromUser).param("fc", fromChat).param("c", chat).param("u", sender).param("seq", seq).param("id", clientId).param("kind", kind).param("content", content)
                .query(MessageService::message).single();
    }

    /** Tells listeners (the RealtimeAnnouncer), after the commit. A failing listener must not turn a saved change into an error. */
    void publish(Object event) {
        try {
            events.publishEvent(event);
        } catch (RuntimeException e) {
            log.warn("A change is saved, but announcing it failed", e);
        }
    }

    /**
     * 50 messages in seq order (oldest first). With after: the next ones past that seq. Otherwise the ones before
     * `before` (default: the newest). hasMore says whether more exist in the direction asked for.
     */
    Page page(UUID me, UUID chat, Long before, Long after, Long around) {
        if (around != null) {
            return around(me, chat, around);
        }
        if (before == null && after == null) {
            Page hot = latest(me, chat);
            if (hot != null) {
                return hot;
            }
        }
        boolean forward = after != null;
        // Read first: a change committed after this is replayed by /changes, never missed.
        long changeSeq = db.sql("select change_seq from public.conversations where id = :c").param("c", chat).query(Long.class).optional().orElse(0L);
        // One statement reads the member row and the messages, so a removal cannot slip in between.
        List<Message> rows = db.sql("select x.* from public.messages x join public.conversation_members me on me.conversation_id = x.conversation_id"
                        + " and me.user_id = :me where x.conversation_id = :c and x.deleted_at is null and " + Members.sees("x.seq", "me") + " and "
                        + (forward ? "x.seq > :cursor order by x.seq asc" : "x.seq < :cursor order by x.seq desc") + " limit :n")
                .param("me", me).param("c", chat)
                .param("cursor", forward ? after : before == null ? Long.MAX_VALUE : before)
                .param("n", PAGE_SIZE + 1)
                .query(MessageService::message).list();
        if (rows.isEmpty() && !members.exists(chat, me)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        boolean more = rows.size() > PAGE_SIZE;
        List<Message> page = new ArrayList<>(rows.subList(0, Math.min(rows.size(), PAGE_SIZE)));
        if (!forward) {
            Collections.reverse(page);
        }
        return new Page(links.fill(me, attachments.withFiles(withStatus(me, chat, page))), more, changeSeq, null);
    }

    /** What the hot cache holds for a chat: its newest rows (up to PAGE_SIZE + 1, erased ones left out), and the counters they were read at. */
    private record Hot(long lastSeq, long changeSeq, List<Message> rows) {}

    private static String hotKey(UUID chat) {
        return "chat:" + chat + ":latest";
    }

    /** Called after an edit or erase: drops the chat's cached rows (a stale entry could never be served anyway, see latest). */
    void forget(UUID chat) {
        cache.delete(hotKey(chat));
    }

    /**
     * Opening a chat: the newest page, from the Redis copy when it is current. Access never comes from the cache: the caller's member
     * row and the chat's counters are read from Postgres every time; the cached rows (everyone's newest, not per reader) are used only
     * if last_seq and change_seq still equal what they were stored at (every new message, edit and erase moves one of them, so a stale
     * copy is impossible, even if Redis missed a delete), and then cut to the caller's own window. Null = use the normal query (cache
     * not usable for this caller, e.g. their window hides too much of the newest rows).
     */
    private Page latest(UUID me, UUID chat) {
        Optional<long[]> counters = db.sql("select last_seq, change_seq from public.conversations where id = :c").param("c", chat)
                .query((rs, i) -> new long[] {rs.getLong(1), rs.getLong(2)}).optional();
        Optional<long[]> window = db.sql("select greatest(history_from_seq, cleared_seq + 1), coalesce(left_at_seq, 9223372036854775807) from public.conversation_members where conversation_id = :c and user_id = :me")
                .param("c", chat).param("me", me).query((rs, i) -> new long[] {rs.getLong(1), rs.getLong(2)}).optional();
        if (counters.isEmpty() || window.isEmpty()) {
            return null; // the normal path answers 404
        }
        long last = counters.get()[0], change = counters.get()[1];
        Hot hot = cache.get(hotKey(chat)).map(s -> {
            try {
                return json.readValue(s, Hot.class);
            } catch (RuntimeException e) {
                return null; // unreadable entry: same as no entry
            }
        }).filter(h -> h.lastSeq() == last && h.changeSeq() == change).orElse(null);
        if (hot == null) {
            List<Message> rows = db.sql("select " + COLUMNS + " from public.messages where conversation_id = :c and deleted_at is null order by seq desc limit :n")
                    .param("c", chat).param("n", PAGE_SIZE + 1).query(MessageService::message).list();
            hot = new Hot(last, change, rows);
            cache.put(hotKey(chat), json.writeValueAsString(hot));
        }
        long from = window.get()[0], to = window.get()[1];
        List<Message> mine = hot.rows().stream().filter(m -> m.seq() >= from && m.seq() <= to).toList();
        boolean complete = hot.rows().size() <= PAGE_SIZE;
        if (mine.size() <= PAGE_SIZE && !complete) {
            return null;
        }
        List<Message> page = new ArrayList<>(mine.subList(0, Math.min(mine.size(), PAGE_SIZE)));
        Collections.reverse(page);
        return new Page(links.fill(me, attachments.withFiles(withStatus(me, chat, page))), mine.size() > PAGE_SIZE, change, null);
    }

    /** To jump to a search hit: up to 25 messages up to and including `seq`, and up to 25 after it. hasMore: older exist; hasMoreAfter: newer exist. */
    private Page around(UUID me, UUID chat, long seq) {
        long changeSeq = db.sql("select change_seq from public.conversations where id = :c").param("c", chat).query(Long.class).optional().orElse(0L);
        String from = "select x.* from public.messages x join public.conversation_members me on me.conversation_id = x.conversation_id"
                + " and me.user_id = :me where x.conversation_id = :c and x.deleted_at is null and " + Members.sees("x.seq", "me") + " and ";
        List<Message> older = db.sql(from + "x.seq <= :s order by x.seq desc limit :n").param("me", me).param("c", chat).param("s", seq).param("n", PAGE_SIZE / 2 + 2)
                .query(MessageService::message).list();
        List<Message> newer = db.sql(from + "x.seq > :s order by x.seq asc limit :n").param("me", me).param("c", chat).param("s", seq).param("n", PAGE_SIZE / 2 + 1)
                .query(MessageService::message).list();
        if (older.isEmpty() && newer.isEmpty() && !members.exists(chat, me)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        boolean moreBefore = older.size() > PAGE_SIZE / 2 + 1, moreAfter = newer.size() > PAGE_SIZE / 2;
        List<Message> page = new ArrayList<>(older.subList(0, Math.min(older.size(), PAGE_SIZE / 2 + 1)));
        Collections.reverse(page);
        page.addAll(newer.subList(0, Math.min(newer.size(), PAGE_SIZE / 2)));
        return new Page(links.fill(me, attachments.withFiles(withStatus(me, chat, page))), moreBefore, changeSeq, moreAfter);
    }

    /** Ticks for the caller's own messages on this page; costs one small query, and none when the page has none of theirs. */
    private List<Message> withStatus(UUID me, UUID chat, List<Message> page) {
        if (page.stream().noneMatch(m -> m.senderId().equals(me) && !"system".equals(m.kind()))) {
            return page;
        }
        var others = members.othersStillIn(chat, me);
        return page.stream().map(m -> m.senderId().equals(me) && !"system".equals(m.kind()) ? m.withStatus(ReceiptService.status(m.createdAt(), m.seq(), others)) : m).toList();
    }

    static Message message(ResultSet rs, int i) throws SQLException {
        return new Message(rs.getObject("id", UUID.class), rs.getObject("conversation_id", UUID.class),
                rs.getObject("sender_id", UUID.class), rs.getLong("seq"), rs.getObject("client_id", UUID.class),
                rs.getString("kind"), rs.getString("content"), ConversationService.instant(rs, "created_at"), null,
                ConversationService.instant(rs, "edited_at"), ConversationService.instant(rs, "deleted_at"), rs.getObject("changed_seq", Long.class), List.of(),
                rs.getObject("reply_to_id", UUID.class), rs.getObject("thread_root_id", UUID.class), rs.getObject("forwarded_from_user_id", UUID.class),
                rs.getObject("forwarded_from_conversation_id", UUID.class), null, null);
    }

    /** Says nothing about the other chat. */
    private static ResponseStatusException clientIdUsedElsewhere() {
        return new ResponseStatusException(HttpStatus.CONFLICT, "client_id already used");
    }
}
