package com.chatapp.push;

import com.google.auth.oauth2.GoogleCredentials;
import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;
import com.google.firebase.messaging.FirebaseMessaging;
import com.google.firebase.messaging.FirebaseMessagingException;
import com.google.firebase.messaging.Message;
import com.google.firebase.messaging.MessagingErrorCode;
import com.google.firebase.messaging.Notification;
import com.google.firebase.messaging.WebpushConfig;
import java.io.ByteArrayInputStream;
import java.util.Base64;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** The one class that talks to Firebase Cloud Messaging. The key (FIREBASE_CREDENTIALS_BASE64) is never logged. */
@Component
class FirebasePushSender implements PushSender {

    private static final Logger log = LoggerFactory.getLogger(FirebasePushSender.class);

    private final FirebaseMessaging fcm;

    FirebasePushSender(@Value("${app.firebase.credentials-base64:}") String credentials) {
        FirebaseMessaging m = null;
        if (!credentials.isBlank()) {
            try {
                var options = FirebaseOptions.builder()
                        .setCredentials(GoogleCredentials.fromStream(new ByteArrayInputStream(Base64.getDecoder().decode(credentials.strip()))))
                        .build();
                m = FirebaseMessaging.getInstance(FirebaseApp.initializeApp(options, "chat-app-push"));
            } catch (Exception e) {
                // Not e itself: some parse errors quote the input.
                log.error("FIREBASE_CREDENTIALS_BASE64 is set but not a usable service account key ({}); push is off", e.getClass().getSimpleName());
            }
        }
        this.fcm = m;
    }

    @Override
    public boolean enabled() {
        return fcm != null;
    }

    @Override
    public Result send(String token, Push push) {
        try {
            fcm.send(Message.builder().setToken(token)
                    .setNotification(Notification.builder().setTitle(push.title()).setBody(push.body()).build())
                    .putAllData(push.data())
                    // A push older than an hour is worthless; matches app.push.max-age-seconds.
                    .setWebpushConfig(WebpushConfig.builder().putHeader("TTL", "3600").build())
                    .build());
            return Result.SENT;
        } catch (FirebaseMessagingException e) {
            MessagingErrorCode c = e.getMessagingErrorCode();
            if (c == MessagingErrorCode.UNREGISTERED || c == MessagingErrorCode.INVALID_ARGUMENT || c == MessagingErrorCode.SENDER_ID_MISMATCH) {
                return Result.BAD_TOKEN;
            }
            log.warn("Firebase did not take a push ({}); it will be tried again", c);
            return Result.RETRY;
        } catch (RuntimeException e) {
            log.warn("Firebase could not be reached ({}); the push will be tried again", e.getClass().getSimpleName());
            return Result.RETRY;
        }
    }
}
