package com.chatapp.auth;

import static com.chatapp.support.LocalSupabase.API_URL;
import static com.chatapp.support.LocalSupabase.DB_PASSWORD;
import static com.chatapp.support.LocalSupabase.DB_URL;
import static com.chatapp.support.LocalSupabase.DB_USER;
import static com.chatapp.support.LocalSupabase.JWT_SECRET;
import static com.chatapp.support.LocalSupabase.SIGNING_KEY;
import static com.chatapp.support.LocalSupabase.goodClaims;
import static com.chatapp.support.LocalSupabase.sign;
import static com.chatapp.support.LocalSupabase.signWithRealKey;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.support.LocalSupabase;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.crypto.ECDSASigner;
import com.nimbusds.jose.crypto.MACSigner;
import com.nimbusds.jose.crypto.RSASSASigner;
import com.nimbusds.jose.jwk.Curve;
import com.nimbusds.jose.jwk.gen.ECKeyGenerator;
import com.nimbusds.jose.jwk.gen.RSAKeyGenerator;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.PlainJWT;
import com.nimbusds.jwt.SignedJWT;
import java.time.Instant;
import java.util.Base64;
import java.util.Date;
import java.util.List;
import java.util.UUID;
import java.util.stream.Stream;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;

/** Real tokens from the local Supabase, and forged ones. Needs the local Supabase running. */
@SpringBootTest
@AutoConfigureMockMvc
class TokenCheckTests {

    static UUID userId;
    static String realToken;

    @Autowired
    MockMvc mvc;

    @DynamicPropertySource
    static void props(DynamicPropertyRegistry r) {
        r.add("app.supabase-url", () -> API_URL);
        r.add("spring.datasource.url", () -> DB_URL);
        r.add("spring.datasource.username", () -> DB_USER);
        r.add("spring.datasource.password", () -> DB_PASSWORD);
    }

    @BeforeAll
    static void createUser() {
        String email = "token-" + UUID.randomUUID() + "@example.test";
        String password = "Pw-" + UUID.randomUUID();
        userId = LocalSupabase.createUser(email, password, "{}");
        realToken = LocalSupabase.signIn(email, password);
    }

    @AfterAll
    static void cleanUp() {
        LocalSupabase.deleteUsers(List.of(userId));
    }

    @Test
    void localSupabaseSignsWithAnAsymmetricKey() throws Exception {
        assertThat(SignedJWT.parse(realToken).getHeader().getAlgorithm()).isEqualTo(JWSAlgorithm.ES256);
    }

    @Test
    void realTokenIsAccepted() throws Exception {
        mvc.perform(get("/api/v1/me").header("Authorization", "Bearer " + realToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(userId.toString()));
    }

    /** Control: a token we sign ourselves with the project's real key, with good claims, is accepted. */
    @Test
    void goodSelfSignedTokenIsAccepted() throws Exception {
        mvc.perform(get("/api/v1/me").header("Authorization", "Bearer " + signWithRealKey(goodClaims(userId).build())))
                .andExpect(status().isOk());
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("refusedTokens")
    void refusesBadToken(String name, String header) throws Exception {
        mvc.perform(get("/api/v1/me").header("Authorization", header)).andExpect(status().isUnauthorized());
    }

    @Test
    void refusesNoToken() throws Exception {
        mvc.perform(get("/api/v1/me")).andExpect(status().isUnauthorized());
    }

    static Stream<Arguments> refusedTokens() throws Exception {
        JWTClaimsSet good = goodClaims(userId).build();
        String kid = SIGNING_KEY.getKeyID();
        var otherEc = new ECKeyGenerator(Curve.P_256).keyID(kid).generate();
        var rsa = new RSAKeyGenerator(2048).keyID(kid).generate();

        String[] parts = realToken.split("\\.");
        String payload = new String(Base64.getUrlDecoder().decode(parts[1]));
        String evilPayload = payload.replace(userId.toString(), UUID.randomUUID().toString());
        String tampered = parts[0] + "." + Base64.getUrlEncoder().withoutPadding().encodeToString(evilPayload.getBytes()) + "." + parts[2];

        Date past = Date.from(Instant.now().minusSeconds(3600));
        return Stream.of(
                Arguments.of("garbage", "Bearer not-a-token"),
                Arguments.of("not a bearer header", "Basic " + realToken),
                Arguments.of("real token with changed payload", "Bearer " + tampered),
                Arguments.of("ES256 signed with another key, same kid", "Bearer " + sign(good, JWSAlgorithm.ES256, new ECDSASigner(otherEc), kid)),
                Arguments.of("RS256 signed with another key, same kid", "Bearer " + sign(good, JWSAlgorithm.RS256, new RSASSASigner(rsa), kid)),
                Arguments.of("HS256 with the project's old shared secret", "Bearer " + sign(good, JWSAlgorithm.HS256, new MACSigner(JWT_SECRET), kid)),
                Arguments.of("HS256 with a random secret", "Bearer " + sign(good, JWSAlgorithm.HS256, new MACSigner("x".repeat(40)), kid)),
                Arguments.of("alg none", "Bearer " + new PlainJWT(good).serialize()),
                Arguments.of("expired", "Bearer " + signWithRealKey(goodClaims(userId).expirationTime(past).build())),
                Arguments.of("no expiry", "Bearer " + signWithRealKey(new JWTClaimsSet.Builder(good).expirationTime(null).build())),
                Arguments.of("wrong issuer", "Bearer " + signWithRealKey(goodClaims(userId).issuer("https://evil.example/auth/v1").build())),
                Arguments.of("wrong audience", "Bearer " + signWithRealKey(goodClaims(userId).audience("somebody-else").build())),
                Arguments.of("role anon", "Bearer " + signWithRealKey(goodClaims(userId).claim("role", "anon").build())),
                Arguments.of("anonymous sign-in user", "Bearer " + signWithRealKey(goodClaims(userId).claim("is_anonymous", true).build())),
                Arguments.of("subject is not a user id", "Bearer " + signWithRealKey(goodClaims(userId).subject("alice").build())));
    }

    /** A valid token for a user that Supabase has since deleted must not create a profile. */
    @Test
    void refusesTokenOfUnknownUser() throws Exception {
        mvc.perform(get("/api/v1/me").header("Authorization", "Bearer " + signWithRealKey(goodClaims(UUID.randomUUID()).build())))
                .andExpect(status().isUnauthorized());
    }
}
