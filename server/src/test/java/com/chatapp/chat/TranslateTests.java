package com.chatapp.chat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.support.SupabaseTestUsers.User;
import com.chatapp.translate.Translator;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import tools.jackson.databind.JsonNode;

/** POST /conversations/{chatId}/messages/{messageId}/translate with a fake translator. */
@Import(TranslateTests.Fake.class)
class TranslateTests extends ChatTestBase {

    static final List<String> sent = new CopyOnWriteArrayList<>();

    @TestConfiguration
    static class Fake {
        @Bean
        @Primary
        Translator fakeTranslator() {
            return new Translator() {
                public boolean on() {
                    return true;
                }

                public String translate(String text, String target) {
                    sent.add(text);
                    return "[" + target + "]" + text.toUpperCase();
                }
            };
        }
    }

    String path(UUID chat, UUID m) {
        return "/api/v1/conversations/" + chat + "/messages/" + m + "/translate";
    }

    @Test
    void aMemberGetsTheTextTranslatedWithCodeKeptAndRepeatsComeFromTheCache() throws Exception {
        User a = user(), b = user(), stranger = user();
        UUID chat = startChat(a, b);
        String content = "see this:\n```\nlet x = 1;\n```\nthanks";
        UUID m = UUID.fromString(body(send(a, chat, content).andExpect(status().isCreated())).get("id").asString());
        sent.clear();

        JsonNode r = body(postAs(b, path(chat, m), "{\"target\":\"hi\"}").andExpect(status().isOk()));
        assertThat(r.get("message_id").asString()).isEqualTo(m.toString());
        assertThat(r.get("target").asString()).isEqualTo("hi");
        assertThat(r.get("text").asString()).isEqualTo("[hi]SEE THIS:\n```\nlet x = 1;\n```\n[hi]THANKS");
        assertThat(sent).containsExactly("see this:", "thanks");

        postAs(b, path(chat, m), "{\"target\":\"hi\"}").andExpect(status().isOk());
        assertThat(sent).hasSize(2); // cached

        postAs(stranger, path(chat, m), "{\"target\":\"hi\"}").andExpect(status().isNotFound());
        postAs(b, path(UUID.randomUUID(), m), "{\"target\":\"hi\"}").andExpect(status().isNotFound());
        postAs(b, path(chat, m), "{\"target\":\"de\"}").andExpect(status().isBadRequest());
        deleteAs(a, "/api/v1/messages/" + m).andExpect(status().isNoContent());
        postAs(b, path(chat, m), "{\"target\":\"fr\"}").andExpect(status().isNotFound());
    }
}
