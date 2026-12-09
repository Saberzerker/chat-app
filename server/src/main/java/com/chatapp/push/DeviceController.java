package com.chatapp.push;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/** Turn notifications on or off for this browser or phone. The owner is always the user in the login token. */
@RestController
@RequestMapping("/api/v1/devices")
class DeviceController {

    static final int MAX_DEVICES = 10;

    record Register(@NotBlank @Size(max = 4096) String fcmToken, @NotBlank @Pattern(regexp = "android|ios|web") String deviceType) {}

    private final JdbcClient db;
    private final PushSender sender;

    DeviceController(JdbcClient db, PushSender sender) {
        this.db = db;
        this.sender = sender;
    }

    /** 201 with the device id. push_available false means the server has no Firebase key: the token is kept but nothing is sent yet. */
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Map<String, Object> register(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody Register body) {
        UUID me = UUID.fromString(jwt.getSubject());
        // A token seen on a new login moves to that person (a shared browser).
        UUID id = db.sql("""
                insert into public.user_devices (user_id, fcm_token, device_type) values (:u, :t, :d)
                on conflict (fcm_token) do update set user_id = excluded.user_id, device_type = excluded.device_type, is_active = true, last_seen_at = now()
                returning id""").param("u", me).param("t", body.fcmToken()).param("d", body.deviceType()).query(UUID.class).single();
        // Keep the ten most recently seen.
        db.sql("delete from public.user_devices where user_id = :u and id not in (select id from public.user_devices where user_id = :u order by last_seen_at desc, id limit :n)")
                .param("u", me).param("n", MAX_DEVICES).update();
        return Map.of("id", id, "push_available", sender.enabled());
    }

    /** Turns notifications off for this device, or logs it out. 404 for someone else's. */
    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void remove(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        found(db.sql("delete from public.user_devices where id = :id and user_id = :u").param("id", id).param("u", UUID.fromString(jwt.getSubject())).update());
    }

    /** The app calls this about every minute while it is open: a device seen in the last two minutes counts as online and gets no push. */
    @PostMapping("/{id}/seen")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void seen(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        found(db.sql("update public.user_devices set last_seen_at = now() where id = :id and user_id = :u").param("id", id).param("u", UUID.fromString(jwt.getSubject())).update());
    }

    private static void found(int rows) {
        if (rows == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
    }
}
