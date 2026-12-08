package com.chatapp.auth;

/** What Supabase hands back after a login or refresh. The refresh token never leaves the server except in the cookie. */
public record Session(String accessToken, String refreshToken, int expiresIn) {

    @Override
    public String toString() {
        return "Session[tokens hidden]";
    }
}
