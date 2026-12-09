package com.chatapp.chat;

import java.util.Map;
import java.util.Set;

/** What a file may be: allowed types, size limits, a safe file name, and whether the first bytes fit the type. No I/O. */
final class AttachmentRules {

    /** 50 MiB. Storage's bucket limit says the same, behind this check. */
    static final long MAX_BYTES = 50L * 1024 * 1024;
    static final long MAX_THUMBNAIL_BYTES = 512L * 1024;
    static final int MAX_NAME = 150;
    static final Set<String> THUMBNAIL_TYPES = Set.of("image/jpeg", "image/png", "image/webp");

    /** Every allowed type and its kind. No SVG, no HTML: nothing here can run script when opened. */
    private static final Map<String, String> KIND = Map.ofEntries(
            Map.entry("image/jpeg", "image"), Map.entry("image/png", "image"), Map.entry("image/webp", "image"),
            Map.entry("video/mp4", "video"), Map.entry("video/webm", "video"),
            Map.entry("audio/mpeg", "audio"), Map.entry("audio/wav", "audio"), Map.entry("audio/mp4", "audio"), Map.entry("audio/x-m4a", "audio"),
            Map.entry("application/pdf", "document"), Map.entry("application/msword", "document"),
            Map.entry("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "document"),
            Map.entry("text/plain", "document"));

    private AttachmentRules() {}

    static java.util.Set<String> types() {
        return KIND.keySet();
    }

    /** The kind for an exact allowed type (no parameters, lower case), else null. */
    static String kindOf(String mime) {
        return mime == null ? null : KIND.get(mime);
    }

    /** Only images, video and audio are shown inside the page; everything else (PDF, documents, text) is saved by the browser. */
    static boolean inline(String kind) {
        return !"document".equals(kind);
    }

    /** "image/png; charset=x" -> "image/png". */
    static String bare(String contentType) {
        if (contentType == null) {
            return "";
        }
        int semi = contentType.indexOf(';');
        return (semi < 0 ? contentType : contentType.substring(0, semi)).trim().toLowerCase(java.util.Locale.ROOT);
    }

    /** A name that is safe as a download name: no folders, no path or header characters, no hidden-file or right-to-left tricks. Never empty. */
    static String cleanName(String raw) {
        String s = raw == null ? "" : raw;
        s = s.substring(Math.max(s.lastIndexOf('/'), s.lastIndexOf((char) 92)) + 1);
        StringBuilder out = new StringBuilder();
        s.codePoints().forEach(cp -> out.appendCodePoint(unsafe(cp) ? '_' : cp));
        s = out.toString();
        // No leading or trailing dots or spaces (hidden files, "..").
        int from = 0;
        int to = s.length();
        while (from < to && (s.charAt(from) == '.' || Character.isWhitespace(s.charAt(from)))) {
            from++;
        }
        while (to > from && (s.charAt(to - 1) == '.' || Character.isWhitespace(s.charAt(to - 1)))) {
            to--;
        }
        s = com.chatapp.text.Text.cut(s.substring(from, to), MAX_NAME);
        return s.isEmpty() ? "file" : s;
    }

    /** Control characters, right-to-left tricks, zero-width characters, and characters that mean something in paths or headers. */
    private static boolean unsafe(int cp) {
        return Character.isISOControl(cp) || cp >= 0x200B && cp <= 0x200F || cp >= 0x202A && cp <= 0x202E || cp >= 0x2066 && cp <= 0x2069
                || cp == 0xFEFF || cp == 0x2028 || cp == 0x2029 || ":*?<>|;,%\"".indexOf(cp) >= 0;
    }

    /** True when the first bytes are what a file of this type starts with. A lie about the type (a page called image/png) fails here. */
    static boolean looksLike(String mime, byte[] h) {
        return switch (mime) {
            case "image/jpeg" -> starts(h, 0, 0xFF, 0xD8, 0xFF);
            case "image/png" -> starts(h, 0, 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A);
            case "image/webp" -> starts(h, 0, 'R', 'I', 'F', 'F') && starts(h, 8, 'W', 'E', 'B', 'P');
            case "audio/wav" -> starts(h, 0, 'R', 'I', 'F', 'F') && starts(h, 8, 'W', 'A', 'V', 'E');
            case "video/mp4", "audio/mp4", "audio/x-m4a" -> starts(h, 4, 'f', 't', 'y', 'p');
            case "video/webm" -> starts(h, 0, 0x1A, 0x45, 0xDF, 0xA3);
            case "audio/mpeg" -> starts(h, 0, 'I', 'D', '3') || h.length >= 2 && (h[0] & 0xFF) == 0xFF && (h[1] & 0xE0) == 0xE0;
            case "application/pdf" -> starts(h, 0, '%', 'P', 'D', 'F', '-');
            case "application/msword" -> starts(h, 0, 0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1);
            case "application/vnd.openxmlformats-officedocument.wordprocessingml.document" -> starts(h, 0, 'P', 'K', 3, 4);
            case "text/plain" -> h.length > 0 && noNul(h);
            default -> false;
        };
    }

    private static boolean starts(byte[] h, int at, int... want) {
        if (h.length < at + want.length) {
            return false;
        }
        for (int i = 0; i < want.length; i++) {
            if ((h[at + i] & 0xFF) != want[i]) {
                return false;
            }
        }
        return true;
    }

    private static boolean noNul(byte[] h) {
        for (byte b : h) {
            if (b == 0) {
                return false;
            }
        }
        return true;
    }
}
