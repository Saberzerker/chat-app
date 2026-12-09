package com.chatapp.profile;

import com.chatapp.config.AppProperties;
import com.chatapp.text.Text;
import java.security.SecureRandom;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class ProfileService {

    static final int USER_SEARCH_LIMIT = 20;
    private static final int USERNAME_MAX = 39;
    private static final String ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
    private static final SecureRandom RANDOM = new SecureRandom();

    private static final String COLUMNS = """
            id, username, github_username, display_name, avatar_path, bio, status, dnd_message,
            app_language, message_language, dnd, sandbox_id is not null as demo, to_char(dnd_from, 'HH24:MI') as dnd_from, to_char(dnd_until, 'HH24:MI') as dnd_until,
            dnd_timezone, dnd_allow_mentions, last_seen_at, created_at""";
    private static final RowMapper<Profile> PROFILE = (rs, i) -> new Profile(
            rs.getObject("id", UUID.class), rs.getString("username"), rs.getString("github_username"),
            rs.getString("display_name"), rs.getString("avatar_path"), rs.getString("bio"), rs.getString("status"),
            rs.getString("dnd_message"), rs.getString("app_language"), rs.getString("message_language"),
            rs.getBoolean("dnd"), rs.getBoolean("demo"), rs.getString("dnd_from"), rs.getString("dnd_until"), rs.getString("dnd_timezone"), rs.getBoolean("dnd_allow_mentions"),
            rs.getTimestamp("last_seen_at") == null ? null : rs.getTimestamp("last_seen_at").toInstant(),
            rs.getTimestamp("created_at").toInstant());

    private final JdbcClient db;
    private final String featuredUsername;

    ProfileService(JdbcClient db, AppProperties props) {
        this.db = db;
        this.featuredUsername = props.featuredUsername() == null ? "" : props.featuredUsername().trim().toLowerCase(Locale.ROOT);
    }

    /** For other features: makes sure the caller has a profile, so a call before GET /me still works. */
    public void ensureExists(UUID userId) {
        getOrCreate(userId);
    }

    /** The caller's profile, created on first login. Safe when two first logins arrive at once. */
    Profile getOrCreate(UUID userId) {
        Optional<Profile> existing = find(userId);
        if (existing.isPresent()) {
            return existing.get();
        }
        // A demo account gets its profile from its sandbox. One without (a half-finished cleanup) must not become a real person.
        if (db.sql("select exists (select 1 from auth.users where id = :id and raw_app_meta_data ->> 'demo_sandbox' is not null)")
                .param("id", userId).query(Boolean.class).single()) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "This demo has ended");
        }
        // Trusted data only: auth.identities is written by Supabase after the provider login.
        // user_metadata is editable by the user, so it is never read here.
        var identity = db.sql("""
                select provider, identity_data ->> 'user_name' as login,
                       coalesce(identity_data ->> 'full_name', identity_data ->> 'name') as name
                from auth.identities where user_id = :id
                order by (provider = 'github') desc, created_at limit 1""")
                .param("id", userId)
                .query((ResultSet rs, int i) -> new String[] {rs.getString("provider"), rs.getString("login"), rs.getString("name")})
                .optional().orElse(new String[3]);
        String github = "github".equals(identity[0]) ? cleanLogin(identity[1]) : null;
        // Cut by characters (an emoji is one), then strip again in case the cut left a trailing space.
        String name = identity[2] == null ? "" : Text.cut(identity[2].strip(), 50).strip();
        if (!Text.usable(name, 50)) {
            name = "";
        }

        for (int attempt = 0; attempt < 10; attempt++) {
            String username = github == null ? "user-" + random(8)
                    : attempt == 0 ? github
                    : github.substring(0, Math.min(github.length(), USERNAME_MAX - 5)) + "-" + random(4);
            try {
                db.sql("""
                        insert into public.profiles (id, username, github_username, display_name)
                        values (:id, :username, :github, :name) on conflict do nothing""")
                        .param("id", userId).param("username", username)
                        .param("github", github, java.sql.Types.VARCHAR)
                        .param("name", name.isEmpty() ? username : name)
                        .update();
            } catch (DuplicateKeyException e) {
                // Kept for safety: `on conflict do nothing` already skips any unique clash without aborting the caller's transaction.
            } catch (DataIntegrityViolationException e) {
                // Only a missing auth.users row (foreign key, 23503) means "unknown user"; any other constraint is our bug.
                if (e.getRootCause() instanceof SQLException sql && "23503".equals(sql.getSQLState())) {
                    throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Unknown user");
                }
                throw e;
            }
            Optional<Profile> created = find(userId);
            if (created.isPresent()) {
                return created.get();
            }
        }
        throw new IllegalStateException("Could not pick a free username");
    }

    /** Null or absent fields stay as they are; an empty bio, dnd_message or message_language clears it. */
    Profile update(UUID userId, PatchRequest p) {
        getOrCreate(userId);
        db.sql("""
                update public.profiles set
                  display_name = coalesce(cast(:displayName as text), display_name),
                  bio = case when cast(:bio as text) is null then bio else nullif(cast(:bio as text), '') end,
                  status = case when cast(:status as text) is null then status else nullif(cast(:status as text), '') end,
                  dnd_message = case when cast(:dndMessage as text) is null then dnd_message else nullif(cast(:dndMessage as text), '') end,
                  app_language = coalesce(cast(:appLanguage as text), app_language),
                  message_language = case when cast(:messageLanguage as text) is null then message_language else nullif(cast(:messageLanguage as text), '') end,
                  dnd = coalesce(cast(:dnd as boolean), dnd),
                  dnd_from = case when cast(:dndFrom as text) is null then dnd_from else cast(nullif(cast(:dndFrom as text), '') as time) end,
                  dnd_until = case when cast(:dndUntil as text) is null then dnd_until else cast(nullif(cast(:dndUntil as text), '') as time) end,
                  dnd_timezone = coalesce(cast(:dndTimezone as text), dnd_timezone),
                  dnd_allow_mentions = coalesce(cast(:dndAllowMentions as boolean), dnd_allow_mentions)
                where id = :id""")
                .param("id", userId)
                .param("displayName", p.displayName() == null ? null : p.displayName().strip(), java.sql.Types.VARCHAR)
                .param("bio", p.bio(), java.sql.Types.VARCHAR)
                .param("status", p.status(), java.sql.Types.VARCHAR)
                .param("dndMessage", p.dndMessage(), java.sql.Types.VARCHAR)
                .param("appLanguage", p.appLanguage(), java.sql.Types.VARCHAR)
                .param("messageLanguage", p.messageLanguage(), java.sql.Types.VARCHAR)
                .param("dnd", p.dnd(), java.sql.Types.BOOLEAN)
                .param("dndFrom", p.dndFrom(), java.sql.Types.VARCHAR)
                .param("dndUntil", p.dndUntil(), java.sql.Types.VARCHAR)
                .param("dndTimezone", p.dndTimezone(), java.sql.Types.VARCHAR)
                .param("dndAllowMentions", p.dndAllowMentions(), java.sql.Types.BOOLEAN)
                .update();
        return find(userId).orElseThrow();
    }

    /** What any logged-in user may see of one person; empty when there is no such id. */
    Optional<UserCard> card(UUID id) {
        return db.sql("select id, username, display_name, avatar_path, github_username, bio, status, sandbox_id is not null as demo from public.profiles where id = :id")
                .param("id", id)
                .query((ResultSet rs, int i) -> new UserCard(rs.getObject("id", UUID.class), rs.getString("username"),
                        rs.getString("display_name"), rs.getString("avatar_path"), rs.getString("github_username"), rs.getString("bio"), rs.getString("status"), rs.getBoolean("demo")))
                .optional();
    }

    /**
     * Copies the GitHub photo and login from the trusted GitHub identity (never user_metadata). The database check allows only
     * https://avatars.githubusercontent.com addresses, so anything else is dropped here. Other providers: photo untouched.
     */
    /** The caller's profile after the sync (created on first use). A photo that is not GitHub's (an upload) is kept. */
    Profile meSynced(UUID id) {
        getOrCreate(id);
        syncAvatar(id);
        return find(id).orElseThrow();
    }

    private void syncAvatar(UUID id) {
        db.sql("""
                update public.profiles p set avatar_path = case
                  when p.avatar_path is not null and p.avatar_path !~ '^https://avatars\\.githubusercontent\\.com/[A-Za-z0-9._~/%-]+(\\?[A-Za-z0-9._~%=&-]*)?$' then p.avatar_path
                  else (
                  select case when i.identity_data ->> 'avatar_url' ~ '^https://avatars\\.githubusercontent\\.com/[A-Za-z0-9._~/%-]+(\\?[A-Za-z0-9._~%=&-]*)?$'
                              and char_length(i.identity_data ->> 'avatar_url') <= 300
                         then i.identity_data ->> 'avatar_url' end
                  from auth.identities i where i.user_id = p.id and i.provider = 'github' order by i.created_at limit 1) end,
                  github_username = (
                  select case when i.identity_data ->> 'user_name' ~ '^[A-Za-z0-9][A-Za-z0-9-]{0,38}$' then lower(i.identity_data ->> 'user_name') end
                  from auth.identities i where i.user_id = p.id and i.provider = 'github' order by i.created_at limit 1)
                where p.id = :id and exists (select 1 from auth.identities i where i.user_id = p.id and i.provider = 'github')""")
                .param("id", id).update();
    }

    /** Other users matching q (username or display name); an empty q lists the featured account first. */
    List<PublicProfile> search(UUID caller, String q) {
        ensureExists(caller); // the wall rule needs the caller's profile
        String term = q.strip().toLowerCase(Locale.ROOT);
        String escaped = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
        return db.sql("""
                select id, username, display_name, avatar_path, github_username, sandbox_id is not null as demo from public.profiles
                where id <> :caller and private.same_sandbox(:caller, id)
                  and (:q = '' or username like :contains escape '\\' or lower(display_name) like :contains escape '\\')
                order by (:q = '' and username = :featured) desc, (username like :prefix escape '\\') desc, username
                limit :limit""")
                .param("caller", caller).param("q", term)
                .param("contains", "%" + escaped + "%").param("prefix", escaped + "%")
                .param("featured", featuredUsername).param("limit", USER_SEARCH_LIMIT)
                .query((ResultSet rs, int i) -> new PublicProfile(rs.getObject("id", UUID.class),
                        rs.getString("username"), rs.getString("display_name"), rs.getString("avatar_path"), rs.getString("github_username"), rs.getBoolean("demo")))
                .list();
    }

    private Optional<Profile> find(UUID id) {
        return db.sql("select " + COLUMNS + " from public.profiles where id = :id").param("id", id).query(PROFILE).optional();
    }

    /** GitHub logins are letters, digits and hyphens. Anything else is ignored and a name is generated. */
    private static String cleanLogin(String login) {
        if (login == null) {
            return null;
        }
        String lower = login.toLowerCase(Locale.ROOT);
        return lower.matches("[a-z0-9][a-z0-9-]{0,38}") ? lower : null;
    }

    private static String random(int n) {
        var sb = new StringBuilder();
        for (int i = 0; i < n; i++) {
            sb.append(ALPHABET.charAt(RANDOM.nextInt(ALPHABET.length())));
        }
        return sb.toString();
    }
}
