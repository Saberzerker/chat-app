package com.chatapp.auth;

import java.util.regex.Pattern;

/** The page a person wanted before login. Only a plain path on our own site is accepted. */
final class ReturnPath {

    private static final int MAX = 512;
    /** Visible ASCII only, no backslash: so no control characters, spaces or non-ASCII tricks. */
    private static final Pattern ALLOWED = Pattern.compile("/[\\x21-\\x5B\\x5D-\\x7E]*");
    /** Percent codes that could hide a slash, backslash or control character; and a % not followed by two hex digits. */
    private static final Pattern RISKY_ESCAPE = Pattern.compile("(?i)%(2f|5c|[01][0-9a-f]|7f)|%(?![0-9a-f]{2})");

    private ReturnPath() {}

    /** The path if safe, else null. A caller that gets null just goes to "/". */
    static String clean(String path) {
        if (path == null || path.length() > MAX || !ALLOWED.matcher(path).matches()
                || path.contains("//") || RISKY_ESCAPE.matcher(path).find()) {
            return null;
        }
        return path;
    }
}
