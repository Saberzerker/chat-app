package com.chatapp.folder;

import com.chatapp.profile.ProfileService;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

/**
 * A person's own folders and archive. Every write takes a lock on the person's profile row first, so two devices
 * reordering, creating or deleting at once run one after the other and positions always stay 0, 1, 2... A folder that is
 * not the caller's answers 404, exactly like one that does not exist.
 */
@Service
class FolderService {

    static final int MAX_FOLDERS = 20;
    static final int MAX_NAME = 30;
    /** Filters, not stored: they come before the person's own folders. */
    static final List<String> SUGGESTED = List.of("unread", "groups", "repos");
    private static final Logger log = LoggerFactory.getLogger(FolderService.class);

    record Folder(String id, String kind, String name, Integer position) {}

    record All(List<Folder> folders, long archivedCount) {}

    private final JdbcClient db;
    private final TransactionTemplate tx;
    private final ProfileService profiles;
    private final ApplicationEventPublisher events;

    FolderService(JdbcClient db, TransactionTemplate tx, ProfileService profiles, ApplicationEventPublisher events) {
        this.db = db;
        this.tx = tx;
        this.profiles = profiles;
        this.events = events;
    }

    All list(UUID me) {
        List<Folder> out = new ArrayList<>(SUGGESTED.stream().map(s -> new Folder(s, "suggested", null, null)).toList());
        out.addAll(own(me));
        long archived = db.sql("select count(*) from public.conversation_members where user_id = :me and archived_at is not null")
                .param("me", me).query(Long.class).single();
        return new All(out, archived);
    }

    Folder create(UUID me, String name) {
        profiles.ensureExists(me);
        Object[] out = new Object[2];
        tx.executeWithoutResult(s -> {
            lock(me);
            int n = own(me).size();
            if (n >= MAX_FOLDERS) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "At most " + MAX_FOLDERS + " folders");
            }
            UUID id = db.sql("insert into public.chat_folders (user_id, name, position) values (:me, :name, :pos) returning id")
                    .param("me", me).param("name", name).param("pos", n).query(UUID.class).single();
            out[0] = new Folder(id.toString(), "own", name, n);
            out[1] = changed(me, "created", id);
        });
        publish((Organized) out[1]);
        return (Folder) out[0];
    }

    /** A new name and/or a position (0 = first of the person's own; past the end = last). Same values change nothing. */
    Folder update(UUID me, UUID id, String name, Integer position) {
        Object[] out = new Object[2];
        tx.executeWithoutResult(s -> {
            lock(me);
            List<Folder> all = own(me);
            Folder mine = all.stream().filter(f -> f.id().equals(id.toString())).findFirst().orElseThrow(FolderService::notFound);
            boolean renamed = name != null && !name.equals(mine.name());
            List<Folder> order = new ArrayList<>(all);
            if (position != null) {
                order.remove(mine);
                order.add(Math.min(position, order.size()), mine);
            }
            boolean moved = !order.equals(all);
            if (renamed) {
                db.sql("update public.chat_folders set name = :n where id = :id").param("n", name).param("id", id).update();
            }
            if (moved) {
                renumber(order);
            }
            out[0] = new Folder(mine.id(), "own", renamed ? name : mine.name(), order.indexOf(mine));
            if (renamed || moved) {
                out[1] = changed(me, renamed && moved ? "updated" : renamed ? "renamed" : "reordered", id);
            }
        });
        publish((Organized) out[1]);
        return (Folder) out[0];
    }

    void delete(UUID me, UUID id) {
        Organized[] e = new Organized[1];
        tx.executeWithoutResult(s -> {
            lock(me);
            int n = db.sql("delete from public.chat_folders where id = :id and user_id = :me").param("id", id).param("me", me).update();
            if (n == 0) {
                throw notFound();
            }
            renumber(own(me));
            e[0] = changed(me, "deleted", id);
        });
        publish(e[0]);
    }

    /** Add or take out one chat. Adding needs the caller to be a member (one who left still is); taking out is always allowed. */
    void setChat(UUID me, UUID folder, UUID chat, boolean add) {
        Organized[] e = new Organized[1];
        tx.executeWithoutResult(s -> {
            lock(me);
            if (!db.sql("select exists (select 1 from public.chat_folders where id = :f and user_id = :me)").param("f", folder).param("me", me)
                    .query(Boolean.class).single()) {
                throw notFound();
            }
            int n;
            if (add) {
                if (!db.sql("select exists (select 1 from public.conversation_members where conversation_id = :c and user_id = :me)")
                        .param("c", chat).param("me", me).query(Boolean.class).single()) {
                    throw notFound();
                }
                n = db.sql("insert into public.chat_folder_items (folder_id, conversation_id) values (:f, :c) on conflict do nothing")
                        .param("f", folder).param("c", chat).update();
            } else {
                n = db.sql("delete from public.chat_folder_items where folder_id = :f and conversation_id = :c").param("f", folder).param("c", chat).update();
            }
            if (n > 0) {
                e[0] = new Organized(me, "folder.chat_updated", Map.of("folder_id", folder, "conversation_id", chat, "in_folder", add));
            }
        });
        publish(e[0]);
    }

    /** Hides or shows the chat for the caller only. One statement on their own member row; the first archive time is kept. */
    void archive(UUID me, UUID chat, boolean on) {
        Optional<Instant> now = db.sql(on
                ? "update public.conversation_members set archived_at = now() where conversation_id = :c and user_id = :me and archived_at is null returning archived_at"
                : "update public.conversation_members set archived_at = null where conversation_id = :c and user_id = :me and archived_at is not null returning now()")
                .param("c", chat).param("me", me).query((rs, i) -> rs.getTimestamp(1).toInstant()).optional();
        if (now.isEmpty()) {
            if (!db.sql("select exists (select 1 from public.conversation_members where conversation_id = :c and user_id = :me)")
                    .param("c", chat).param("me", me).query(Boolean.class).single()) {
                throw notFound();
            }
            return; // already in that state
        }
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("conversation_id", chat);
        p.put("archived_at", on ? now.get() : null);
        publish(new Organized(me, "archive.updated", p));
    }

    /**
     * Silences pushes from this chat for the caller only: until `until`, or until unmuted when `until` is null ('infinity' in the
     * database). `until` null with on=false unmutes. Repeating the same state changes and announces nothing; 404 if not a member.
     */
    void mute(UUID me, UUID chat, boolean on, Instant until) {
        String value = !on ? null : until == null ? "infinity" : until.toString();
        boolean changed = db.sql("update public.conversation_members set muted_until = cast(:v as timestamptz) where conversation_id = :c and user_id = :me"
                + " and muted_until is distinct from cast(:v as timestamptz)").param("v", value, java.sql.Types.VARCHAR).param("c", chat).param("me", me).update() > 0;
        if (!changed) {
            if (!db.sql("select exists (select 1 from public.conversation_members where conversation_id = :c and user_id = :me)")
                    .param("c", chat).param("me", me).query(Boolean.class).single()) {
                throw notFound();
            }
            return;
        }
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("conversation_id", chat);
        p.put("muted", on);
        p.put("muted_until", on ? until : null); // muted with null = until unmuted
        publish(new Organized(me, "mute.updated", p));
    }

    private List<Folder> own(UUID me) {
        return db.sql("select id, name, position from public.chat_folders where user_id = :me order by position, id").param("me", me)
                .query((rs, i) -> new Folder(rs.getString("id"), "own", rs.getString("name"), rs.getInt("position"))).list();
    }

    private void lock(UUID me) {
        db.sql("select id from public.profiles where id = :me for update").param("me", me).query(UUID.class).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    /** Positions become 0, 1, 2... in the order given; rows already right are not written. */
    private void renumber(List<Folder> order) {
        for (int i = 0; i < order.size(); i++) {
            if (order.get(i).position() == null || order.get(i).position() != i) {
                db.sql("update public.chat_folders set position = :p where id = :id").param("p", i).param("id", UUID.fromString(order.get(i).id())).update();
            }
        }
    }

    /** The whole ordered list as stored (inside the transaction), so a device that missed an event converges on the next one. */
    private Organized changed(UUID me, String reason, UUID folder) {
        return new Organized(me, "folder.updated", Map.of("reason", reason, "folder_id", folder, "folders", own(me)));
    }

    private void publish(Organized e) {
        if (e == null) {
            return;
        }
        try {
            events.publishEvent(e);
        } catch (RuntimeException ex) {
            log.warn("A folder change is saved, but announcing it failed", ex);
        }
    }

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND);
    }
}
