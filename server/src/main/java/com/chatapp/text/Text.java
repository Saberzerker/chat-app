package com.chatapp.text;

/** Checks for text people type, shared by profiles and messages. The text itself is never changed. */
public final class Text {

    private Text() {}

    /** No NUL (Postgres refuses it in text) and no half of an emoji (not valid UTF-8, so Postgres would refuse it too). */
    public static boolean clean(String s) {
        if (s == null) {
            return true;
        }
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == 0) {
                return false;
            }
            if (Character.isHighSurrogate(c)) {
                if (i + 1 >= s.length() || !Character.isLowSurrogate(s.charAt(i + 1))) {
                    return false;
                }
                i++;
            } else if (Character.isLowSurrogate(c)) {
                return false;
            }
        }
        return true;
    }

    /** Clean, shows something (not only spaces, control, zero-width or blank-looking characters), and at most max characters (emoji count once). */
    public static boolean usable(String s, int max) {
        return s != null && clean(s) && s.codePointCount(0, s.length()) <= max && !s.codePoints().allMatch(Text::invisible);
    }

    /** The first max characters, never splitting an emoji. */
    public static String cut(String s, int max) {
        return s.codePointCount(0, s.length()) <= max ? s : s.substring(0, s.offsetByCodePoints(0, max));
    }

    private static boolean invisible(int cp) {
        return Character.isWhitespace(cp) || Character.isSpaceChar(cp) || Character.isISOControl(cp)
                || Character.getType(cp) == Character.FORMAT
                // Letters that render as blanks.
                || cp == 0x3164 || cp == 0x2800 || cp == 0x115F || cp == 0x1160 || cp == 0xFFA0;
    }
}
