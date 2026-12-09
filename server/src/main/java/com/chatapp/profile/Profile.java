package com.chatapp.profile;

import java.time.Instant;
import java.util.UUID;

/** The caller's own profile; demo is true for a demo sandbox's Alice or Bob. Never holds an email: Supabase keeps that in auth.users. */
record Profile(
        UUID id,
        String username,
        String githubUsername,
        String displayName,
        String avatarPath,
        String bio,
        String status,
        String dndMessage,
        String appLanguage,
        String messageLanguage,
        boolean dnd,
        boolean demo,
        String dndFrom,
        String dndUntil,
        String dndTimezone,
        boolean dndAllowMentions,
        Instant lastSeenAt,
        Instant createdAt) {}
