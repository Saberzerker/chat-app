package com.chatapp.config;

import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.TransientDataAccessException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/** The database is busy or unreachable: 503 tells the website this can work later, so it retries. */
@RestControllerAdvice
class TryAgainAdvice {

    @ExceptionHandler({DataAccessResourceFailureException.class, TransientDataAccessException.class, CannotCreateTransactionException.class})
    ResponseEntity<Void> tryAgain() {
        return ResponseEntity.status(503).header(HttpHeaders.RETRY_AFTER, "2").build();
    }
}
