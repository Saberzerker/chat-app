package com.chatapp.profile;

import com.chatapp.text.Text;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** PATCH /me. Only these fields can change: username and github_username are not editable. */
record PatchRequest(
        @Size(max = 50) String displayName,
        @Size(max = 300) String bio,
        @Size(max = 80) String status,
        @Size(max = 200) String dndMessage,
        @Pattern(regexp = "[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}") String appLanguage,
        @Pattern(regexp = "|[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}") String messageLanguage,
        Boolean dnd) {

    /** A name must show something (not only spaces or zero-width characters), and text may not hold NUL, which Postgres refuses. */
    @AssertTrue
    boolean isTextUsable() {
        return (displayName == null || Text.usable(displayName, 50)) && Text.clean(bio) && Text.clean(status) && Text.clean(dndMessage);
    }
}
