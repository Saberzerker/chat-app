package com.chatapp.profile;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
class ProfileController {

    private final ProfileService profiles;

    ProfileController(ProfileService profiles) {
        this.profiles = profiles;
    }

    @GetMapping("/me")
    Profile me(@AuthenticationPrincipal Jwt jwt) {
        return profiles.getOrCreate(UUID.fromString(jwt.getSubject()));
    }

    @PatchMapping("/me")
    Profile updateMe(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody PatchRequest body) {
        return profiles.update(UUID.fromString(jwt.getSubject()), body);
    }

    @GetMapping("/users")
    List<PublicProfile> users(@AuthenticationPrincipal Jwt jwt, @RequestParam(defaultValue = "") @Size(max = 50) String q) {
        return profiles.search(UUID.fromString(jwt.getSubject()), q);
    }
}
