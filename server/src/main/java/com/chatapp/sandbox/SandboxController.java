package com.chatapp.sandbox;

import com.chatapp.config.AppProperties;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/demo")
class SandboxController {

    private final Sandboxes sandboxes;
    private final String siteOrigin;

    SandboxController(Sandboxes sandboxes, AppProperties props) {
        this.sandboxes = sandboxes;
        this.siteOrigin = props.siteOrigin();
    }

    /**
     * Makes a link that lets another browser join this sandbox. The token is shown only in this answer (the server keeps
     * a hash); asking again makes a new link and the old one stops working. 403 unless the caller is a demo account.
     * The token is in the address's #fragment, which browsers never send to any server.
     */
    @PostMapping("/share")
    ResponseEntity<Map<String, String>> share(@AuthenticationPrincipal Jwt jwt) {
        String token = sandboxes.share(UUID.fromString(jwt.getSubject()));
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(Map.of("token", token, "url", siteOrigin + "/#join=" + token));
    }
}
