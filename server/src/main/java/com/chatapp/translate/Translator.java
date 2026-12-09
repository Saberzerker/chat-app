package com.chatapp.translate;

import java.util.Map;

/** Turns plain text into another language. One implementation per service, so the service can be swapped. */
public interface Translator {

    /** The languages offered, code to the name the service knows them by. */
    Map<String, String> LANGUAGES = Map.of("en", "english", "ar", "arabic", "hi", "hindi", "fr", "french", "ja", "japanese");

    boolean on();

    /** {@code target} is a key of {@link #LANGUAGES}. Throws {@link Unavailable} when the service is off or fails. */
    String translate(String text, String target);

    class Unavailable extends RuntimeException {
        public Unavailable(String why) {
            super(why);
        }
    }
}
