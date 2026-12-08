package com.chatapp.chat;

import com.chatapp.chat.Api.Conversation;
import com.chatapp.chat.Api.ListItem;
import com.chatapp.chat.Api.Member;
import com.chatapp.chat.Api.Started;
import com.chatapp.profile.ProfileService;
import com.chatapp.profile.PublicProfile;
import java.sql.ResultSet;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
class ConversationService {

    static final int LIST_LIMIT = 200;
    private static final ResponseStatusException NOT_FOUND = new ResponseStatusException(HttpStatus.NOT_FOUND);

    private final JdbcClient db;
    private final Members members;
    private final ProfileService profiles;

    ConversationService(JdbcClient db, Members members, ProfileService profiles) {
        this.db = db;
        this.members = members;
        this.profiles = profiles;
    }

    /** Finds or makes the 1-1 between the caller and other. Safe when both start at once: direct_key is unique. */
    @Transactional
    Started startDirect(UUID me, UUID other) {
        if (me.equals(other)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Cannot chat with yourself");
        }
        profiles.ensureExists(me);
        if (!db.sql("select exists (select 1 from public.profiles where id = :id)").param("id", other).query(Boolean.class).single()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No such user");
        }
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
        return new Started(detail(id), made.isPresent());
    }

    Conversation get(UUID me, UUID id) {
        if (members.find(id, me).isEmpty()) {
            throw NOT_FOUND;
        }
        return detail(id);
    }

    private Conversation detail(UUID id) {
        var row = db.sql("select type, created_at from public.conversations where id = :id").param("id", id)
                .query((rs, i) -> new Object[] {rs.getString("type"), instant(rs, "created_at")}).single();
        List<Member> people = db.sql("""
                select p.id, p.username, p.display_name, p.avatar_path, m.role
                from public.conversation_members m join public.profiles p on p.id = m.user_id
                where m.conversation_id = :id order by m.joined_at, p.id""")
                .param("id", id)
                .query((rs, i) -> new Member(rs.getObject("id", UUID.class), rs.getString("username"),
                        rs.getString("display_name"), rs.getString("avatar_path"), rs.getString("role")))
                .list();
        return new Conversation(id, (String) row[0], (Instant) row[1], people);
    }

    /**
     * The chat list in one query: the other person, the newest message the caller may see, and how many
     * messages from others are past their read_seq. Newest first; a chat with no messages sorts by when it was made.
     */
    List<ListItem> list(UUID me) {
        return db.sql("""
                select c.id, c.type, c.created_at,
                       p.id as other_id, p.username, p.display_name, p.avatar_path,
                       lm.id as m_id, lm.sender_id, lm.seq, lm.client_id, lm.kind, lm.content, lm.created_at as m_created_at,
                       coalesce(u.n, 0) as unread
                from public.conversation_members me
                join public.conversations c on c.id = me.conversation_id
                join public.conversation_members om on om.conversation_id = c.id and om.user_id <> me.user_id
                join public.profiles p on p.id = om.user_id
                left join lateral (
                    select x.* from public.messages x
                    where x.conversation_id = c.id and x.seq >= me.history_from_seq
                      and (me.left_at_seq is null or x.seq <= me.left_at_seq) and x.deleted_at is null
                    order by x.seq desc limit 1) lm on true
                left join lateral (
                    select count(*) as n from public.messages x
                    where x.conversation_id = c.id and x.seq > me.read_seq and x.seq >= me.history_from_seq
                      and (me.left_at_seq is null or x.seq <= me.left_at_seq) and x.deleted_at is null
                      and x.sender_id <> me.user_id) u on true
                where me.user_id = :me and c.type = 'direct'
                order by coalesce(lm.created_at, c.created_at) desc, c.id
                limit :limit""")
                .param("me", me).param("limit", LIST_LIMIT)
                .query((ResultSet rs, int i) -> {
                    Message last = rs.getObject("m_id") == null ? null : new Message(rs.getObject("m_id", UUID.class),
                            rs.getObject("id", UUID.class), rs.getObject("sender_id", UUID.class), rs.getLong("seq"),
                            rs.getObject("client_id", UUID.class), rs.getString("kind"), rs.getString("content"),
                            instant(rs, "m_created_at"));
                    return new ListItem(rs.getObject("id", UUID.class), rs.getString("type"), instant(rs, "created_at"),
                            new PublicProfile(rs.getObject("other_id", UUID.class), rs.getString("username"),
                                    rs.getString("display_name"), rs.getString("avatar_path")),
                            last, rs.getLong("unread"));
                })
                .list();
    }

    static Instant instant(ResultSet rs, String column) throws java.sql.SQLException {
        Timestamp t = rs.getTimestamp(column);
        return t == null ? null : t.toInstant();
    }
}
