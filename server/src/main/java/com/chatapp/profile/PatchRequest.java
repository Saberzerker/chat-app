package com.chatapp.profile;

import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** PATCH /me. Only these fields can change: username and github_username are not editable. */
record PatchRequest(
        @Size(max = 50) @Pattern(regexp = "(?s).*\\S.*") String displayName,
        @Size(max = 300) String bio,
        @Size(max = 200) String dndMessage,
        @Pattern(regexp = "[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}") String appLanguage,
        @Pattern(regexp = "|[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}") String messageLanguage,
        Boolean dnd) {}
