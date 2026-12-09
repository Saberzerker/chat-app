package com.chatapp.storage;

import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/** Storage down or confused: 503 so the website retries. */
@RestControllerAdvice
class StorageAdvice {

    @ExceptionHandler(Storage.Unavailable.class)
    ResponseEntity<Void> tryAgain() {
        return ResponseEntity.status(503).header(HttpHeaders.RETRY_AFTER, "5").build();
    }
}
