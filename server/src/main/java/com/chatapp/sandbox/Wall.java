package com.chatapp.sandbox;

import java.util.Collection;
import java.util.HashSet;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * The wall between demo sandboxes and everyone else. Two people may find or link each other only when they have the
 * same profiles.sandbox_id (null for real people, so real meets real). The rule itself is the database function
 * private.same_sandbox, which is also used inside queries (user search); anything that finds, starts or adds people
 * must come through here or use that function, never compare sandbox ids by hand.
 * Across the wall the answer is always 404 "No such user", the same as for a person who does not exist.
 */
@Component
public class Wall {

    private final JdbcClient db;

    Wall(JdbcClient db) {
        this.db = db;
    }

    /** True when both people exist and are on the same side of the wall. */
    public boolean allows(UUID me, UUID other) {
        return db.sql("select private.same_sandbox(:a, :b)").param("a", me).param("b", other).query(Boolean.class).single();
    }

    /** 404 unless every one of others exists on my side of the wall. */
    public void requireAll(UUID me, Collection<UUID> others) {
        for (UUID other : new HashSet<>(others)) {
            if (!allows(me, other)) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No such user");
            }
        }
    }

    public void require(UUID me, UUID other) {
        requireAll(me, java.util.List.of(other));
    }

    /** True for a demo sandbox account (they cannot edit their profile). */
    public boolean isSandbox(UUID user) {
        return db.sql("select exists (select 1 from public.profiles where id = :id and sandbox_id is not null)")
                .param("id", user).query(Boolean.class).single();
    }
}
