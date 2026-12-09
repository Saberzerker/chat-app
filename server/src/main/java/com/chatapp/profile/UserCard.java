package com.chatapp.profile;

import java.util.UUID;

/** GET /users/{id}: the public profile plus bio and status. Never email, language or do-not-disturb fields. */
record UserCard(UUID id, String username, String displayName, String avatarPath, String githubUsername, String bio, String status, boolean demo) {}
