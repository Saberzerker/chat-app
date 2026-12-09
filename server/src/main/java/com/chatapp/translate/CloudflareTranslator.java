package com.chatapp.translate;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Everything about Cloudflare Workers AI (model m2m100-1.2b) lives here. */
@Component
class CloudflareTranslator implements Translator {

    private static final Logger log = LoggerFactory.getLogger(CloudflareTranslator.class);
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final Duration TIMEOUT = Duration.ofSeconds(8);

    private final CloudflareProperties props;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3))
            .followRedirects(HttpClient.Redirect.NEVER).build();

    CloudflareTranslator(CloudflareProperties props) {
        this.props = props;
    }

    @Override
    public boolean on() {
        return props.accountId() != null && !props.accountId().isBlank() && props.apiToken() != null && !props.apiToken().isBlank();
    }

    @Override
    public String translate(String text, String target) {
        if (!on()) {
            throw new Unavailable("off");
        }
        try {
            var req = HttpRequest.newBuilder(URI.create(props.apiUrl() + "/client/v4/accounts/" + props.accountId().strip()
                            + "/ai/run/@cf/meta/m2m100-1.2b"))
                    .timeout(TIMEOUT).header("Authorization", "Bearer " + props.apiToken().strip())
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body(text, target))))
                    .build();
            var res = http.send(req, HttpResponse.BodyHandlers.ofString());
            JsonNode out = res.statusCode() == 200 ? JSON.readTree(res.body()).path("result").path("translated_text") : null;
            if (out == null || !out.isString()) {
                log.warn("Cloudflare translation failed with HTTP {}", res.statusCode()); // status only: the body may echo the request
                throw new Unavailable("http " + res.statusCode());
            }
            return out.asString();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new Unavailable("interrupted");
        } catch (Unavailable e) {
            throw e;
        } catch (Exception e) {
            log.warn("Cloudflare translation failed: {}", e.getClass().getSimpleName());
            throw new Unavailable(e.getClass().getSimpleName());
        }
    }

    /** m2m100 guesses badly without a source language, so name it when the script gives it away (Latin text is left to the model). */
    static Map<String, String> body(String text, String target) {
        String source = text.codePoints().mapToObj(Character.UnicodeScript::of).map(sc -> switch (sc) {
            case ARABIC -> "arabic";
            case DEVANAGARI -> "hindi";
            case HIRAGANA, KATAKANA, HAN -> "japanese";
            default -> null;
        }).filter(java.util.Objects::nonNull).findFirst().orElse(null);
        return source == null ? Map.of("text", text, "target_lang", LANGUAGES.get(target))
                : Map.of("text", text, "source_lang", source, "target_lang", LANGUAGES.get(target));
    }
}
