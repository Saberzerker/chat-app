package com.chatapp.profile;

import com.chatapp.sandbox.Wall;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
class ProfileController {

    private final ProfileService profiles;
    private final Wall wall;

    ProfileController(ProfileService profiles, Wall wall) {
        this.profiles = profiles;
        this.wall = wall;
    }

    @GetMapping("/me")
    Profile me(@AuthenticationPrincipal Jwt jwt) {
        return profiles.meSynced(UUID.fromString(jwt.getSubject()));
    }

    @GetMapping("/users/{id}")
    UserCard user(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        UUID me = UUID.fromString(jwt.getSubject());
        profiles.ensureExists(me);
        wall.require(me, id); // 404 across the wall, same as for nobody
        return profiles.card(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "No such user"));
    }

    @PatchMapping("/me")
    Profile updateMe(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody PatchRequest body) {
        UUID id = UUID.fromString(jwt.getSubject());
        if (wall.isSandbox(id)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Demo accounts cannot be edited");
        }
        return profiles.update(id, body);
    }

    @GetMapping("/users")
    List<PublicProfile> users(@AuthenticationPrincipal Jwt jwt, @RequestParam(defaultValue = "") @Size(max = 50) String q) {
        return profiles.search(UUID.fromString(jwt.getSubject()), q);
    }
}
