package com.chatapp.auth;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;

class ReturnPathTests {

    /** A backslash, written as a character code so no editor or shell can swallow it. */
    static final String BS = String.valueOf((char) 92);

    @ParameterizedTest
    @ValueSource(strings = {"/", "/chat", "/chat/abc-123?tab=1#top", "/a/b%20c"})
    void acceptsPlainPathsOnOurSite(String path) {
        assertThat(ReturnPath.clean(path)).isEqualTo(path);
    }

    static Stream<String> unsafe() {
        return Stream.of(
                "//evil.example", "///evil.example", "/" + BS + "evil.example", BS + BS + "evil.example", BS + "/evil.example",
                "https://evil.example", "http://evil.example/", "javascript:alert(1)", "evil.example", "", " /x", "/ x",
                "/%2fevil.example", "/%2Fevil.example", "/%5cevil.example", "/%5Cevil.example", "/%0d%0aSet-Cookie:a=b",
                "/%0A", "/%00", "/%7f", "/%", "/%zz", "/a\r\nb", "/a\tb", "/a\u0000b", "/a\u0085b", "/café", "/‮evil",
                "/a//b", "/?u=https://evil.example", "/a b", "/a" + BS + "b");
    }

    @ParameterizedTest
    @MethodSource("unsafe")
    void refusesAnythingThatCouldLeaveTheSiteOrSplitAHeader(String path) {
        assertThat(ReturnPath.clean(path)).isNull();
    }

    @Test
    void nullAndTooLong() {
        assertThat(ReturnPath.clean(null)).isNull();
        assertThat(ReturnPath.clean("/" + "a".repeat(512))).isNull();
        assertThat(ReturnPath.clean("/" + "a".repeat(511))).isNotNull();
    }
}
