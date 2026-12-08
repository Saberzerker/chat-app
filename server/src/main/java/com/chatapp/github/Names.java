package com.chatapp.github;

import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;

/** Everything the user types that ends up in a GitHub address is checked here and encoded here. */
final class Names {

    private static final Pattern OWNER = Pattern.compile("[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?");
    private static final Pattern REPO = Pattern.compile("[A-Za-z0-9._-]{1,100}");
    // Git's own rules for branch names (git check-ref-format), minus what has no business in a URL.
    private static final Pattern BAD_BRANCH = Pattern.compile("[\\x00-\\x20\\x7f~^:?*\\[\\\\]|\\.\\.|@\\{|//|^[/.-]|[/.]$|\\.lock(/|$)|/\\.");

    private Names() {}

    static String owner(String s) {
        return require(s != null && OWNER.matcher(s).matches(), s);
    }

    static String repo(String s) {
        return require(s != null && REPO.matcher(s).matches() && !s.equals(".") && !s.equals(".."), s);
    }

    /** Slashes are fine (feature/login); they are encoded when used. */
    static String branch(String s) {
        return require(s != null && s.length() <= 255 && !s.equals("@") && !BAD_BRANCH.matcher(s).find(), s);
    }

    /** A path inside the repo: no empty, "." or ".." parts, no backslashes or control characters. */
    static String path(String s) {
        boolean ok = s != null && !s.isEmpty() && s.length() <= 1024 && s.chars().noneMatch(c -> c < 0x20 || c == 0x7f || c == '\\');
        if (ok) {
            for (String part : s.split("/", -1)) {
                ok &= !part.isEmpty() && !part.equals(".") && !part.equals("..");
            }
        }
        return require(ok, s);
    }

    /** One URL path part: everything but letters, digits and - . _ is percent-encoded, so "/" and "%" cannot slip through. */
    static String enc(String s) {
        return URLEncoder.encode(s, StandardCharsets.UTF_8).replace("+", "%20").replace("*", "%2A");
    }

    /** A path where each part is encoded and the slashes stay. */
    static String encPath(String p) {
        StringBuilder b = new StringBuilder();
        for (String part : p.split("/", -1)) {
            b.append(b.isEmpty() ? "" : "/").append(enc(part));
        }
        return b.toString();
    }

    /** A real GitHub link, or null: https, host exactly github.com, no login in the address, no odd port. */
    static String[] githubLink(String url) {
        if (url == null || url.length() > 2048) {
            return null;
        }
        try {
            URI u = new URI(url.strip());
            if (!"https".equalsIgnoreCase(u.getScheme()) || !"github.com".equalsIgnoreCase(u.getHost())
                    || u.getRawUserInfo() != null || (u.getPort() != -1 && u.getPort() != 443) || u.getRawPath() == null) {
                return null;
            }
            String[] parts = u.getRawPath().replaceAll("^/+|/+$", "").split("/");
            for (int i = 0; i < parts.length; i++) {
                parts[i] = java.net.URLDecoder.decode(parts[i], StandardCharsets.UTF_8);
            }
            return parts;
        } catch (Exception e) {
            return null;
        }
    }

    private static String require(boolean ok, String s) {
        if (!ok) {
            throw GitHubFailure.invalid();
        }
        return s;
    }
}
