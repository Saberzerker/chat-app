package com.chatapp.push;

import java.util.Map;

/** Where pushes go. FirebasePushSender is the only one; swap it by providing another bean. */
public interface PushSender {

    enum Result {
        SENT,
        /** The device token is dead (logged out, app removed): stop using it. */
        BAD_TOKEN,
        /** The service is down, over its free limit or refused our key: try again later. */
        RETRY
    }

    record Push(String title, String body, Map<String, String> data) {}

    /** False when no key is configured: nothing is sent and waiting pushes stay until it is. */
    boolean enabled();

    /** Never throws. */
    Result send(String token, Push push);
}
