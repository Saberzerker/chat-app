package com.chatapp.chat;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

/** A database that is down or busy answers 503 with Retry-After, so the website's automatic retry knows it can work later. */
class TryAgainTests extends ChatTestBase {

    @MockitoBean
    MessageService messageService;

    @Test
    void databaseTroubleIs503WithRetryAfter() throws Exception {
        Mockito.when(messageService.send(Mockito.any(), Mockito.any(), Mockito.any(), Mockito.any(), Mockito.any(), Mockito.any()))
                .thenThrow(new DataAccessResourceFailureException("db down"));
        mvc.perform(post("/api/v1/conversations/" + UUID.randomUUID() + "/messages")
                        .with(jwt().jwt(j -> j.subject(UUID.randomUUID().toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"client_id\":\"" + UUID.randomUUID() + "\",\"content\":\"hi\"}"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(header().exists("Retry-After"));
    }
}
