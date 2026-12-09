package com.chatapp.profile;

import java.util.UUID;

/** What other users may see. Add a field here only if it is fine for every logged-in user to read. */
public record PublicProfile(UUID id, String username, String displayName, String avatarPath, String githubUsername, boolean demo) {}
