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
        Boolean dnd,
        @Pattern(regexp = "|([01]\\d|2[0-3]):[0-5]\\d") String dndFrom,
        @Pattern(regexp = "|([01]\\d|2[0-3]):[0-5]\\d") String dndUntil,
        @Size(max = 64) String dndTimezone,
        Boolean dndAllowMentions) {

    /** Hours come as a pair ("" for both clears them) and must differ; the zone must be a real one (IANA name, e.g. Europe/Paris). */
    @AssertTrue
    boolean isDndUsable() {
        return (dndFrom == null) == (dndUntil == null) && !(dndFrom != null && !dndFrom.isEmpty() && dndFrom.equals(dndUntil))
                && (dndFrom == null || dndFrom.isEmpty() == dndUntil.isEmpty())
                && (dndTimezone == null || java.time.ZoneId.getAvailableZoneIds().contains(dndTimezone) && !dndTimezone.startsWith("SystemV"));
    }

    /** A name must show something (not only spaces or zero-width characters), and text may not hold NUL, which Postgres refuses. */
    @AssertTrue
    boolean isTextUsable() {
        return (displayName == null || Text.usable(displayName, 50)) && Text.clean(bio) && Text.clean(status) && Text.clean(dndMessage);
    }
}
