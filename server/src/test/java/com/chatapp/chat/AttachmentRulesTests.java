package com.chatapp.chat;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** The pure rules: types, names, first bytes. No Supabase needed. */
class AttachmentRulesTests {

    @Test
    void onlyTheDesignDocsTypesAreAllowed() {
        for (String ok : new String[] {"image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm", "audio/mpeg", "audio/wav", "audio/mp4",
                "application/pdf", "application/msword", "text/plain"}) {
            assertThat(AttachmentRules.kindOf(ok)).as(ok).isNotNull();
        }
        // Anything that can run script when opened, or is not on the list.
        for (String no : new String[] {"image/svg+xml", "text/html", "application/xhtml+xml", "application/javascript", "text/xml", "application/octet-stream",
                "image/gif", "IMAGE/PNG", "image/png; charset=x", "", "image/*"}) {
            assertThat(AttachmentRules.kindOf(no)).as(no).isNull();
        }
        assertThat(AttachmentRules.kindOf(null)).isNull();
    }

    @Test
    void documentsAreSavedNotShownInline() {
        assertThat(AttachmentRules.inline(AttachmentRules.kindOf("application/pdf"))).isFalse();
        assertThat(AttachmentRules.inline(AttachmentRules.kindOf("text/plain"))).isFalse();
        assertThat(AttachmentRules.inline(AttachmentRules.kindOf("image/png"))).isTrue();
    }

    @Test
    void fileNamesLoseEveryPathAndHeaderCharacter() {
        assertThat(AttachmentRules.cleanName("../../etc/passwd")).isEqualTo("passwd");
        assertThat(AttachmentRules.cleanName("C:\\Users\\x\\cv.pdf")).isEqualTo("cv.pdf");
        assertThat(AttachmentRules.cleanName("a\r\nSet-Cookie: x=1.png")).doesNotContain("\r").doesNotContain("\n");
        assertThat(AttachmentRules.cleanName("say \"hi\";.png")).doesNotContain("\"").doesNotContain(";");
        assertThat(AttachmentRules.cleanName("..")).isEqualTo("file");
        assertThat(AttachmentRules.cleanName("   ")).isEqualTo("file");
        assertThat(AttachmentRules.cleanName(".hidden")).isEqualTo("hidden");
        assertThat(AttachmentRules.cleanName("photo\u202Egnp.exe")).doesNotContain("\u202E");
        assertThat(AttachmentRules.cleanName("x".repeat(500))).hasSize(AttachmentRules.MAX_NAME);
        assertThat(AttachmentRules.cleanName("Фото 😀.png")).isEqualTo("Фото 😀.png");
    }

    @Test
    void theFirstBytesMustFitTheDeclaredType() {
        byte[] png = {(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A, 0};
        assertThat(AttachmentRules.looksLike("image/png", png)).isTrue();
        assertThat(AttachmentRules.looksLike("image/jpeg", png)).isFalse();
        // A page pretending to be a picture, or a picture pretending to be a PDF.
        assertThat(AttachmentRules.looksLike("image/png", "<html><script>".getBytes())).isFalse();
        assertThat(AttachmentRules.looksLike("image/jpeg", "<svg onload=alert(1)>".getBytes())).isFalse();
        assertThat(AttachmentRules.looksLike("application/pdf", png)).isFalse();
        assertThat(AttachmentRules.looksLike("application/pdf", "%PDF-1.7".getBytes())).isTrue();
        assertThat(AttachmentRules.looksLike("image/webp", "RIFF\0\0\0\0WEBPVP8 ".getBytes())).isTrue();
        assertThat(AttachmentRules.looksLike("audio/wav", "RIFF\0\0\0\0WEBPVP8 ".getBytes())).isFalse();
        assertThat(AttachmentRules.looksLike("video/mp4", "\0\0\0\u0018ftypisom".getBytes())).isTrue();
        assertThat(AttachmentRules.looksLike("audio/mpeg", "ID3\4".getBytes())).isTrue();
        assertThat(AttachmentRules.looksLike("text/plain", "hello".getBytes())).isTrue();
        assertThat(AttachmentRules.looksLike("text/plain", new byte[] {'a', 0, 'b'})).isFalse();
        assertThat(AttachmentRules.looksLike("image/png", new byte[0])).isFalse();
        assertThat(AttachmentRules.looksLike("text/plain", new byte[0])).isFalse();
    }

    @Test
    void contentTypeParametersAreIgnoredWhenComparing() {
        assertThat(AttachmentRules.bare("Image/PNG; charset=x")).isEqualTo("image/png");
        assertThat(AttachmentRules.bare(null)).isEmpty();
    }
}
