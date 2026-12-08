package com.chatapp.outbox;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Sends unsent outbox_events rows (id order) through the EventSender and marks them sent. It runs on its own scheduler
 * thread: a chat request only inserts a row and never waits on Kafka. Kafka down means rows pile up and go out, in order,
 * when it returns. The limits: sent rows are deleted after {@code keep-sent-hours} (default 24), and unsent rows older than
 * {@code max-age-hours} (default 168 = 7 days) are deleted too, with a warning, because a push or translation that late
 * is worthless; the chat itself is unaffected.
 * <p>
 * Delivery is at least once: a crash between Kafka's confirmation and the mark sends that row again. A consumer must
 * ignore an event whose {@code id} it has already handled (ids rise per conversation, so remembering the last id per
 * conversation is enough).
 * <p>
 * shortcut: one server instance. Two instances would both read the same unsent rows and publish each twice; before running
 * more than one, read the batch with {@code for update skip locked} in a transaction (or elect one publisher).
 */
@Component
@EnableScheduling
public class OutboxPublisher {

    private static final Logger log = LoggerFactory.getLogger(OutboxPublisher.class);

    private final JdbcClient db;
    private final EventSender sender;
    private final int batch;
    private final int keepSentHours;
    private final int maxAgeHours;
    private boolean down;

    OutboxPublisher(JdbcClient db, EventSender sender, @Value("${app.outbox.batch:100}") int batch,
            @Value("${app.outbox.keep-sent-hours:24}") int keepSentHours, @Value("${app.outbox.max-age-hours:168}") int maxAgeHours) {
        this.db = db;
        this.sender = sender;
        this.batch = batch;
        this.keepSentHours = keepSentHours;
        this.maxAgeHours = maxAgeHours;
    }

    @Scheduled(fixedDelayString = "${app.outbox.poll-ms:500}", initialDelayString = "${app.outbox.poll-ms:500}")
    public void publishOnce() {
        if (!sender.enabled()) {
            return;
        }
        try {
            List<OutboxEvent> rows = db.sql("select id, event_type, conversation_id, message_id, user_id, kind, created_at from public.outbox_events"
                    + " where published_at is null order by id limit :n").param("n", batch).query(OutboxPublisher::row).list();
            if (rows.isEmpty()) {
                return;
            }
            int ok = sender.send(rows);
            if (ok > 0) {
                db.sql("update public.outbox_events set published_at = clock_timestamp() where id in (:ids)")
                        .param("ids", rows.subList(0, ok).stream().map(OutboxEvent::id).toList()).update();
            }
            if (ok < rows.size() && !down) {
                log.warn("Kafka is not taking events; they wait in outbox_events and go out when it returns");
            }
            if (ok == rows.size() && down) {
                log.info("Kafka is back; the waiting events are going out");
            }
            down = ok < rows.size();
        } catch (RuntimeException e) {
            log.warn("The outbox publisher failed and will try again", e);
        }
    }

    @Scheduled(fixedDelay = 3_600_000, initialDelay = 60_000)
    public void cleanUp() {
        try {
            int sent = db.sql("delete from public.outbox_events where published_at < clock_timestamp() - make_interval(hours => :h)").param("h", keepSentHours).update();
            int dropped = db.sql("delete from public.outbox_events where published_at is null and created_at < clock_timestamp() - make_interval(hours => :h)").param("h", maxAgeHours).update();
            if (dropped > 0) {
                log.warn("Dropped {} outbox events that were never sent in {} hours", dropped, maxAgeHours);
            }
            log.debug("Outbox cleanup removed {} sent and {} too-old rows", sent, dropped);
        } catch (RuntimeException e) {
            log.warn("The outbox cleanup failed and will try again", e);
        }
    }

    private static OutboxEvent row(ResultSet rs, int i) throws SQLException {
        return new OutboxEvent(rs.getLong("id"), rs.getString("event_type"), rs.getObject("conversation_id", UUID.class),
                rs.getObject("message_id", UUID.class), rs.getObject("user_id", UUID.class), rs.getString("kind"), rs.getTimestamp("created_at").toInstant());
    }
}
