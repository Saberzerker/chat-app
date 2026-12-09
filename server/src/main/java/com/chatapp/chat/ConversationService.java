package com.chatapp.chat;

import com.chatapp.chat.Api.Conversation;
import com.chatapp.chat.Api.ListItem;
import com.chatapp.chat.Api.Member;
import com.chatapp.chat.Api.Started;
import com.chatapp.profile.ProfileService;
import com.chatapp.profile.PublicProfile;
import com.chatapp.sandbox.Wall;
import java.sql.ResultSet;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import org.springframework.web.server.ResponseStatusException;

@Service
class ConversationService {

    static final int LIST_LIMIT = 200;
    /** Mute state of the member row `me`. 'infinity' is read as null here: the driver turns it into a strange date. */
    private static final String MUTE = " coalesce(me.muted_until > now(), false) as muted,"
            + " case when me.muted_until > now() and me.muted_until <> 'infinity' then me.muted_until end as muted_until";

    private final JdbcClient db;
    private final Members members;
    private final ProfileService profiles;
    private final JsonMapper json;
    private final Wall wall;

    ConversationService(JdbcClient db, Members members, ProfileService profiles, JsonMapper json, Wall wall) {
        this.db = db;
        this.members = members;
        this.profiles = profiles;
        this.json = json;
        this.wall = wall;
    }

    /** Finds or makes the 1-1 between the caller and other. Safe when both start at once: direct_key is unique. */
    @Transactional
    Started startDirect(UUID me, UUID other) {
        if (me.equals(other)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Cannot chat with yourself");
        }
        profiles.ensureExists(me);
        wall.require(me, other); // also 404 when the other person does not exist
        String key = me.compareTo(other) < 0 ? me + ":" + other : other + ":" + me;
        // If the other side is inserting the same key right now, this waits for them, then does nothing.
        Optional<UUID> made = db.sql("""
                insert into public.conversations (type, direct_key, created_by) values ('direct', :key, :me)
                on conflict (direct_key) do nothing returning id""")
                .param("key", key).param("me", me).query(UUID.class).optional();
        UUID id;
        if (made.isPresent()) {
            id = made.get();
            db.sql("insert into public.conversation_members (conversation_id, user_id) values (:c, :a), (:c, :b)")
                    .param("c", id).param("a", me).param("b", other).update();
        } else {
            id = db.sql("select id from public.conversations where direct_key = :key").param("key", key).query(UUID.class).single();
        }
        return new Started(detail(id, me), made.isPresent());
    }

    /** One snapshot for the whole answer, so a removal cannot land between the caller's row and the member list. */
    @Transactional(isolation = Isolation.REPEATABLE_READ, readOnly = true)
    Conversation get(UUID me, UUID id) {
        if (!members.exists(id, me)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        return detail(id, me);
    }

    /** The chat as `viewer` may know it: someone who left sees the name and members as they were at their last message. */
    Conversation detail(UUID id, UUID viewer) {
        var row = db.sql("select c.type, c.created_at, case when me.left_at_seq is null then c.history_open end as history_open, me.left_at_seq, "
                        + Members.NAME_AS_SEEN + " as name,"
                        + " case when me.left_at_seq is null then c.description end as description, me.left_at_seq is null and c.avatar_path is not null as has_photo,"
                        + MUTE + ", rr.repo_owner, rr.repo_name, rr.owner_verified from public.conversations c"
                        + " join public.conversation_members me on me.conversation_id = c.id and me.user_id = :me"
                        + " left join public.repo_rooms rr on rr.conversation_id = c.id where c.id = :id")
                .param("id", id).param("me", viewer)
                .query((rs, i) -> new Object[] {rs.getString("type"), instant(rs, "created_at"), rs.getObject("history_open", Boolean.class),
                        rs.getObject("left_at_seq", Long.class), rs.getString("name"),
                        rs.getString("description"), rs.getBoolean("has_photo"), rs.getBoolean("muted"), instant(rs, "muted_until"),
                        rs.getString("repo_owner") == null ? null : new Api.Repo(rs.getString("repo_owner"), rs.getString("repo_name"), rs.getBoolean("owner_verified"))}).single();
        String type = (String) row[0];
        Long leftAt = (Long) row[3];
        List<Member> people = !"direct".equals(type) && leftAt != null ? snapshot(id, leftAt) : db.sql("""
                select p.id, p.username, p.display_name, p.avatar_path, p.github_username, m.role, m.delivered_seq, m.read_seq, m.joined_at
                from public.conversation_members m join public.profiles p on p.id = m.user_id
                where m.conversation_id = :id and (:direct or m.left_at_seq is null) order by m.joined_at, p.id""")
                .param("id", id).param("direct", "direct".equals(type))
                .query((rs, i) -> new Member(rs.getObject("id", UUID.class), rs.getString("username"),
                        rs.getString("display_name"), rs.getString("avatar_path"), rs.getString("github_username"), rs.getString("role"),
                        rs.getLong("delivered_seq"), rs.getLong("read_seq"), instant(rs, "joined_at")))
                .list();
        return new Conversation(id, type, (Instant) row[1], people, (String) row[4], (Boolean) row[2], leftAt,
                (Api.Repo) row[9], (String) row[5], (Boolean) row[6], (Boolean) row[7], (Instant) row[8]);
    }

    /** Who was in the group just before `leftAt`, worked out from the system messages up to then (nothing newer is read). */
    private List<Member> snapshot(UUID chat, long leftAt) {
        Map<UUID, String> roles = new LinkedHashMap<>();
        for (String content : db.sql("select content from public.messages where conversation_id = :c and kind = 'system' and seq < :s order by seq")
                .param("c", chat).param("s", leftAt).query(String.class).list()) {
            JsonNode e = json.readTree(content);
            switch (e.get("event").asString()) {
                case "created" -> {
                    roles.put(id(e, "actor_id"), "admin");
                    e.get("user_ids").forEach(u -> roles.put(UUID.fromString(u.asString()), "member"));
                }
                case "added" -> e.get("user_ids").forEach(u -> roles.put(UUID.fromString(u.asString()), "member"));
                case "removed", "left" -> roles.remove(id(e, "user_id"));
                case "made_admin" -> roles.put(id(e, "user_id"), "admin");
                case "admin_removed" -> roles.put(id(e, "user_id"), "member");
                default -> { }
            }
        }
        Map<UUID, Member> found = new LinkedHashMap<>();
        if (!roles.isEmpty()) {
            db.sql("select id, username, display_name, avatar_path, github_username from public.profiles where id in (:ids)").param("ids", roles.keySet())
                    .query((rs, i) -> new Member(rs.getObject("id", UUID.class), rs.getString("username"), rs.getString("display_name"),
                            rs.getString("avatar_path"), rs.getString("github_username"), roles.get(rs.getObject("id", UUID.class)), null, null, null))
                    .list().forEach(m -> found.put(m.id(), m));
        }
        return roles.keySet().stream().filter(found::containsKey).map(found::get).toList();
    }

    private static UUID id(JsonNode e, String field) {
        return UUID.fromString(e.get(field).asString());
    }

    /**
     * The chat list in one query: the other person, the newest message the caller may see, and how many
     * messages from others are past their read_seq. Newest first; a chat with no messages sorts by when it was made.
     * Without filters the caller's archived chats are left out. {@code folder}: "unread", "groups", "repos" or the id of one
     * of the caller's own folders (404 for anyone else's); {@code archived}: true lists only archived chats. Not both.
     */
    List<ListItem> list(UUID me, String folder, Boolean archived) {
        boolean onlyArchived = Boolean.TRUE.equals(archived);
        if (onlyArchived && folder != null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Use folder or archived, not both");
        }
        String filter = switch (folder == null ? "" : folder) {
            case "" -> "";
            case "unread" -> " and coalesce(u.n, 0) > 0";
            case "groups" -> " and c.type = 'group'";
            case "repos" -> " and c.type = 'repo'";
            default -> ownFolder(me, folder);
        };
        return db.sql("""
                select c.id, c.type, c.created_at, me.left_at_seq, """ + " " + Members.NAME_AS_SEEN + " " + """
                as name,
                       p.id as other_id, p.username, p.display_name, p.avatar_path, p.github_username, p.sandbox_id is not null as other_demo,
                       lm.id as m_id, lm.sender_id, lm.seq, lm.client_id, lm.kind, lm.content, lm.created_at as m_created_at, lm.edited_at as m_edited_at,
                       coalesce(u.n, 0) as unread, me.archived_at,
                       me.left_at_seq is null and c.avatar_path is not null as has_photo,
                       """ + MUTE + "," + """
                       (select coalesce(array_agg(fi.folder_id order by f.position), '{}') from public.chat_folder_items fi
                        join public.chat_folders f on f.id = fi.folder_id
                        where fi.conversation_id = c.id and f.user_id = me.user_id) as folder_ids
                from public.conversation_members me
                join public.conversations c on c.id = me.conversation_id
                left join public.profiles p on c.type = 'direct' and p.id =
                    (select om.user_id from public.conversation_members om where om.conversation_id = c.id and om.user_id <> me.user_id limit 1)
                left join lateral (
                    select x.* from public.messages x
                    where x.conversation_id = c.id and """ + " " + Members.sees("x.seq", "me") + " " + """
                      and x.deleted_at is null
                    order by x.seq desc limit 1) lm on true
                left join lateral (
                    select count(*) as n from public.messages x
                    where x.conversation_id = c.id and x.seq > me.read_seq and """ + " " + Members.sees("x.seq", "me") + " " + """
                      and x.deleted_at is null and x.sender_id <> me.user_id and x.kind <> 'system') u on true
                where me.user_id = :me and me.hidden_at is null and c.type in ('direct', 'group', 'repo')""" + (onlyArchived ? " and me.archived_at is not null" : " and me.archived_at is null") + filter + " " + """
                order by coalesce(lm.created_at, c.created_at) desc, c.id
                limit :limit""")
                .param("me", me).param("limit", LIST_LIMIT)
                .query((ResultSet rs, int i) -> {
                    Message last = rs.getObject("m_id") == null ? null : new Message(rs.getObject("m_id", UUID.class),
                            rs.getObject("id", UUID.class), rs.getObject("sender_id", UUID.class), rs.getLong("seq"),
                            rs.getObject("client_id", UUID.class), rs.getString("kind"), rs.getString("content"),
                            instant(rs, "m_created_at"), null, instant(rs, "m_edited_at"), null, null);
                    PublicProfile other = rs.getObject("other_id") == null ? null : new PublicProfile(rs.getObject("other_id", UUID.class),
                            rs.getString("username"), rs.getString("display_name"), rs.getString("avatar_path"), rs.getString("github_username"), rs.getBoolean("other_demo"));
                    return new ListItem(rs.getObject("id", UUID.class), rs.getString("type"), instant(rs, "created_at"), other,
                            last, rs.getLong("unread"), rs.getString("name"), rs.getObject("left_at_seq", Long.class),
                            instant(rs, "archived_at"), List.of((UUID[]) rs.getArray("folder_ids").getArray()),
                            rs.getBoolean("has_photo"), rs.getBoolean("muted"), instant(rs, "muted_until"));
                })
                .list();
    }

    /** SQL for "in this folder"; 400 for an id that is not one, 404 unless it is the caller's own folder. */
    private String ownFolder(UUID me, String folder) {
        UUID id;
        try {
            id = UUID.fromString(folder);
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown folder");
        }
        if (!db.sql("select exists (select 1 from public.chat_folders where id = :f and user_id = :me)").param("f", id).param("me", me).query(Boolean.class).single()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        return " and exists (select 1 from public.chat_folder_items xi where xi.conversation_id = c.id and xi.folder_id = '" + id + "')";
    }

    static Instant instant(ResultSet rs, String column) throws java.sql.SQLException {
        Timestamp t = rs.getTimestamp(column);
        return t == null ? null : t.toInstant();
    }
}
