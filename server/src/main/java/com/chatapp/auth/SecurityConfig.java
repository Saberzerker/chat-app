package com.chatapp.auth;

import static org.springframework.security.config.Customizer.withDefaults;

import com.chatapp.config.AppProperties;
import java.util.List;
import java.util.UUID;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.OAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2TokenValidatorResult;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtValidators;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

/** Every call except the health check needs a Supabase login token, which Spring verifies itself. */
@Configuration
class SecurityConfig {

    @Bean
    SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
        return http
                .cors(withDefaults())
                // API calls use the Authorization header, so no CSRF. The cookie calls (/auth/refresh, /auth/logout) check Origin instead.
                .csrf(AbstractHttpConfigurer::disable)
                .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(a -> a
                        .requestMatchers(HttpMethod.GET, "/api/v1/health").permitAll()
                        // Cookie calls: the callback needs this browser's own cookie, refresh and logout check Origin.
                        .requestMatchers("/api/v1/auth/**").permitAll()
                        .anyRequest().authenticated())
                .oauth2ResourceServer(o -> o.jwt(withDefaults()))
                .build();
    }

    /** Only origins in ALLOWED_ORIGINS may call the API from a browser; never list https://*.vercel.app. */
    @Bean
    CorsConfigurationSource corsConfigurationSource(AppProperties props) {
        var cors = new CorsConfiguration();
        cors.setAllowedOriginPatterns(props.allowedOrigins());
        cors.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE"));
        cors.setAllowedHeaders(List.of("Authorization", "Content-Type", "Accept"));
        cors.setMaxAge(3600L);
        var source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/api/**", cors);
        return source;
    }

    /**
     * Checks signature (ES256 or RS256 only, so HS256 and "none" are refused), expiry, issuer and
     * audience against the project's public keys, fetched from its JWKS address and cached.
     */
    @Bean
    JwtDecoder jwtDecoder(AppProperties props) {
        String issuer = props.supabaseUrl().replaceAll("/+$", "") + "/auth/v1";
        var decoder = NimbusJwtDecoder.withJwkSetUri(issuer + "/.well-known/jwks.json")
                .jwsAlgorithm(SignatureAlgorithm.ES256)
                .jwsAlgorithm(SignatureAlgorithm.RS256)
                .build();
        decoder.setJwtValidator(new DelegatingOAuth2TokenValidator<>(
                JwtValidators.createDefaultWithIssuer(issuer), supabaseClaims()));
        return decoder;
    }

    /** A real user's token: has an expiry, audience and role "authenticated", is not anonymous, and sub is a UUID. */
    private static OAuth2TokenValidator<Jwt> supabaseClaims() {
        return jwt -> {
            boolean ok = jwt.getExpiresAt() != null
                    && jwt.getAudience() != null && jwt.getAudience().contains("authenticated")
                    && "authenticated".equals(jwt.getClaimAsString("role"))
                    && !Boolean.TRUE.equals(jwt.getClaim("is_anonymous"))
                    && isUuid(jwt.getSubject());
            return ok ? OAuth2TokenValidatorResult.success()
                    : OAuth2TokenValidatorResult.failure(new OAuth2Error("invalid_token", "Not a user token", null));
        };
    }

    private static boolean isUuid(String s) {
        try {
            UUID.fromString(s);
            return true;
        } catch (RuntimeException e) {
            return false;
        }
    }
}
