package com.chatapp.config;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Answers 413 to a request body over the limit before anything reads it, login or not. Auth calls carry a tiny JSON
 * body (about 1 KB at most); the biggest real body elsewhere is a 4000-character message, which as escaped JSON is
 * under 48 KB, so 64 KB. A declared Content-Length is checked at once; a chunked body (no length) is read here up to
 * the limit, which is small enough to keep in memory.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
class BodyLimitFilter extends OncePerRequestFilter {

    static final int AUTH_LIMIT = 1024;
    static final int OTHER_LIMIT = 64 * 1024;

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
            throws ServletException, IOException {
        int limit = req.getRequestURI().startsWith("/api/v1/auth/") ? AUTH_LIMIT : OTHER_LIMIT;
        long length = req.getContentLengthLong();
        if (length > limit) {
            tooBig(res);
            return;
        }
        if (length < 0 && req.getHeader("Transfer-Encoding") != null) {
            byte[] body = req.getInputStream().readNBytes(limit + 1);
            if (body.length > limit) {
                tooBig(res);
                return;
            }
            req = new Buffered(req, body);
        }
        chain.doFilter(req, res);
    }

    private static void tooBig(HttpServletResponse res) {
        res.setStatus(413);
        res.setHeader("Connection", "close");
    }

    /** The same request, with its (already read) body served from memory. */
    private static final class Buffered extends HttpServletRequestWrapper {
        private final byte[] body;

        Buffered(HttpServletRequest req, byte[] body) {
            super(req);
            this.body = body;
        }

        @Override
        public ServletInputStream getInputStream() {
            var in = new ByteArrayInputStream(body);
            return new ServletInputStream() {
                @Override public int read() { return in.read(); }
                @Override public int read(byte[] b, int off, int len) { return in.read(b, off, len); }
                @Override public boolean isFinished() { return in.available() == 0; }
                @Override public boolean isReady() { return true; }
                @Override public void setReadListener(ReadListener l) { throw new UnsupportedOperationException(); }
            };
        }

        @Override
        public BufferedReader getReader() {
            String enc = getCharacterEncoding();
            Charset cs = enc == null ? StandardCharsets.UTF_8 : Charset.forName(enc);
            return new BufferedReader(new InputStreamReader(getInputStream(), cs));
        }
    }
}
