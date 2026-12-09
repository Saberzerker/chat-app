package com.chatapp.chat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.chatapp.support.LocalSupabase;
import com.chatapp.support.SupabaseTestUsers.User;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import tools.jackson.databind.JsonNode;

/** Real Redis, stopped and started while chats are read. Only runs through scripts/redis-e2e.sh; skipped in the normal suite (no Docker needed there). */
@EnabledIfEnvironmentVariable(named = "REDIS_E2E_URL", matches = ".+")
@TestPropertySource(properties = "app.redis.pause-ms=500")
class RedisEndToEndTests extends ChatTestBase {

    @DynamicPropertySource
    static void redis(DynamicPropertyRegistry r) {
        r.add("app.redis.url", () -> System.getenv().getOrDefault("REDIS_E2E_URL", ""));
    }

    static void compose(String... args) throws Exception {
        List<String> cmd = new ArrayList<>(List.of("docker", "compose", "-f", System.getenv("REDIS_E2E_COMPOSE_FILE")));
        cmd.addAll(List.of(args));
        assertThat(new ProcessBuilder(cmd).inheritIO().start().waitFor()).isZero();
    }

    List<String> open(User u, UUID chat) throws Exception {
        List<String> out = new ArrayList<>();
        for (JsonNode m : body(getAs(u, "/api/v1/conversations/" + chat + "/messages").andExpect(status().isOk())).get("messages")) {
            out.add(m.get("content").asString());
        }
        return out;
    }

    @Test
    void theCopyIsUsedAndChatKeepsWorkingWhileRedisIsStopped() throws Exception {
        User a = user(), b = user();
        UUID chat = startChat(a, b);
        send(a, chat, "one").andExpect(status().isCreated());
        assertThat(open(b, chat)).containsExactly("one");
        // Changed behind the server's back: only a real copy in Redis still says "one".
        LocalSupabase.exec("update public.messages set content = 'TAMPERED' where conversation_id = ?::uuid", chat);
        assertThat(open(a, chat)).containsExactly("one");
        send(b, chat, "two").andExpect(status().isCreated());
        assertThat(open(a, chat)).containsExactly("TAMPERED", "two");

        compose("stop", "redis");
        send(a, chat, "three while redis is down").andExpect(status().isCreated());
        assertThat(open(b, chat)).containsExactly("TAMPERED", "two", "three while redis is down");
        compose("start", "redis");
        Thread.sleep(2000);
        assertThat(open(a, chat)).containsExactly("TAMPERED", "two", "three while redis is down");
        LocalSupabase.exec("update public.messages set content = 'TAMPERED AGAIN' where conversation_id = ?::uuid and content = 'TAMPERED'", chat);
        assertThat(open(b, chat)).containsExactly("TAMPERED", "two", "three while redis is down"); // served from the restarted Redis
    }
}
