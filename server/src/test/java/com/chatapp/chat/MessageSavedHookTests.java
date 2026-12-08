package com.chatapp.chat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.support.SupabaseTestUsers.User;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Import;
import org.springframework.context.event.EventListener;

/** S2-4 hooks in by listening for MessageCreated. It fires once per saved message, and a failing listener cannot undo the save. */
@Import(MessageSavedHookTests.Listener.class)
class MessageSavedHookTests extends ChatTestBase {

    static final List<MessageCreated> seen = new CopyOnWriteArrayList<>();

    @TestConfiguration
    static class Listener {
        @EventListener
        void on(MessageCreated e) {
            seen.add(e);
            throw new IllegalStateException("Realtime is down");
        }
    }

    @Test
    void announcesEachNewMessageOnceToBothMembersAndSurvivesAFailingListener() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        seen.clear();
        UUID cid = UUID.randomUUID();
        send(a, chat, cid, "hi").andExpect(status().isCreated());
        send(a, chat, cid, "hi").andExpect(status().isOk()); // a retry is not announced again
        assertThat(seen).hasSize(1);
        assertThat(seen.get(0).message().content()).isEqualTo("hi");
        assertThat(seen.get(0).message().seq()).isEqualTo(1);
        assertThat(seen.get(0).memberIds()).containsExactlyInAnyOrder(a.id(), b.id());
        assertThat(messageCount(chat)).isEqualTo(1);
    }

    @Test
    void aMemberWhoLeftIsNotToldAboutLaterMessages() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        send(a, chat, "before").andExpect(status().isCreated());
        com.chatapp.support.LocalSupabase.exec("update public.conversation_members set left_at_seq = 1 where conversation_id = ? and user_id = ?", chat, b.id());
        seen.clear();
        send(a, chat, "after").andExpect(status().isCreated());
        assertThat(seen).hasSize(1);
        assertThat(seen.get(0).memberIds()).containsExactly(a.id());
    }
}
