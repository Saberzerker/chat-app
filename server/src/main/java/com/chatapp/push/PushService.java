package com.chatapp.push;

import com.chatapp.outbox.OutboxEvent;
import com.chatapp.push.PushSender.Push;
import com.chatapp.push.PushSender.Result;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

/**
 * Turns outbox events into grouped pushes (design A5). handle() runs for each event Kafka delivers: it only counts, per person
 * and chat, the messages waiting in push_state (ids and counts, never text). flushOnce() runs every few seconds and sends one
 * push per waiting person and chat, after re-checking they are still offline, not in do-not-disturb, and still have a device.
 * <p>
 * Rules: the first message goes out at once; later ones wait until {@code group-seconds} (300) after the last push and go as
 * one ("3 new messages"). Kafka delivers at least once, so an event at or below last_event_id is ignored. A push the sender
 * could not deliver (service down, free limit reached, key refused) is tried again after {@code retry-seconds}, and dropped once
 * older than {@code max-age-seconds} (3600). A dead token switches that device off. If a person has several devices and some
 * take it, it counts as sent (shortcut: no per-device retry; add one if a lost push on the second device ever matters).
 * Chat never waits on any of this.
 * <p>
 * Also dropped at send time: a muted chat (conversation_members.muted_until in the future, 'infinity' = until unmuted), and do-not-disturb:
 * the switch on and, if hours are set, the person's local time (dnd_timezone) inside from-until (may cross midnight). A waiting push
 * that holds a message @mentioning the person passes do-not-disturb when they kept "let mentions through" (dnd_allow_mentions); mute still wins.
 * shortcut: one server instance, like OutboxPublisher.
 */
@Service
public class PushService {

    private static final Logger log = LoggerFactory.getLogger(PushService.class);

    /** A device seen this recently counts as online (the app pings /devices/{id}/seen every minute while open). */
    static final int ONLINE_SECONDS = 120;

    private final JdbcClient db;
    private final PushSender sender;
    private final int groupSeconds;
    private final int maxAgeSeconds;
    private final int retrySeconds;

    PushService(JdbcClient db, PushSender sender, @Value("${app.push.group-seconds:300}") int groupSeconds,
            @Value("${app.push.max-age-seconds:3600}") int maxAgeSeconds, @Value("${app.push.retry-seconds:60}") int retrySeconds) {
        this.db = db;
        this.sender = sender;
        this.groupSeconds = groupSeconds;
        this.maxAgeSeconds = maxAgeSeconds;
        this.retrySeconds = retrySeconds;
    }

    /** Counts a new text or media message for each other member who has a live device. Safe to call twice with the same event. */
    public void handle(OutboxEvent e) {
        if (!"message.created".equals(e.type()) || "system".equals(e.kind())) {
            return;
        }
        db.sql("""
                insert into public.push_state as p (user_id, conversation_id, last_event_id, pending, sender_id, first_at, send_after, mentioned)
                select m.user_id, :conv, :id, 1, :sender, now(), now(),
                       exists (select 1 from public.message_mentions mm where mm.message_id = :msg and mm.user_id = m.user_id)
                from public.conversation_members m
                where m.conversation_id = :conv and m.left_at_seq is null and m.user_id <> :sender
                  and exists (select 1 from public.user_devices d where d.user_id = m.user_id and d.is_active)
                on conflict (user_id, conversation_id) do update set
                    last_event_id = excluded.last_event_id,
                    pending = p.pending + 1,
                    mentioned = case when p.pending = 0 then excluded.mentioned else p.mentioned or excluded.mentioned end,
                    sender_id = case when p.pending = 0 then excluded.sender_id when p.sender_id = excluded.sender_id then p.sender_id end,
                    first_at = case when p.pending = 0 then now() else p.first_at end,
                    send_after = case when p.pending = 0 then greatest(now(), p.last_sent_at + make_interval(secs => :group)) else p.send_after end
                where p.last_event_id < excluded.last_event_id""")
                .param("conv", e.conversationId()).param("id", e.id()).param("msg", e.messageId()).param("sender", e.userId()).param("group", groupSeconds).update();
    }

    @Scheduled(fixedDelayString = "${app.push.poll-ms:5000}", initialDelayString = "${app.push.poll-ms:5000}")
    public void flushOnce() {
        if (!sender.enabled()) {
            return;
        }
        try {
            record Due(UUID user, UUID conversation, int pending, UUID senderId, boolean tooOld, boolean wanted, boolean mentioned) {}
            List<Due> due = db.sql("""
                    select p.user_id, p.conversation_id, p.pending, p.sender_id,
                           p.first_at < clock_timestamp() - make_interval(secs => :age) as too_old,
                           not (pr.dnd and not (p.mentioned and pr.dnd_allow_mentions) and (pr.dnd_from is null or case
                                when pr.dnd_from < pr.dnd_until then (clock_timestamp() at time zone pr.dnd_timezone)::time >= pr.dnd_from and (clock_timestamp() at time zone pr.dnd_timezone)::time < pr.dnd_until
                                else (clock_timestamp() at time zone pr.dnd_timezone)::time >= pr.dnd_from or (clock_timestamp() at time zone pr.dnd_timezone)::time < pr.dnd_until end))
                           and not exists (select 1 from public.conversation_members cm where cm.conversation_id = p.conversation_id
                                and cm.user_id = p.user_id and cm.muted_until > clock_timestamp())
                           and not exists (select 1 from public.user_devices d where d.user_id = p.user_id and d.is_active
                                and d.last_seen_at > clock_timestamp() - make_interval(secs => :online)) as wanted, p.mentioned
                    from public.push_state p join public.profiles pr on pr.id = p.user_id
                    where p.pending > 0 and p.send_after <= clock_timestamp() order by p.send_after limit 50""")
                    .param("age", maxAgeSeconds).param("online", ONLINE_SECONDS)
                    .query((rs, n) -> new Due(rs.getObject("user_id", UUID.class), rs.getObject("conversation_id", UUID.class), rs.getInt("pending"),
                            rs.getObject("sender_id", UUID.class), rs.getBoolean("too_old"), rs.getBoolean("wanted"), rs.getBoolean("mentioned")))
                    .list();
            for (Due d : due) {
                if (d.tooOld() || !d.wanted()) {
                    clear(d.user(), d.conversation(), false);
                    continue;
                }
                if (deliver(d.user(), d.conversation(), d.pending(), d.senderId(), d.mentioned())) {
                    clear(d.user(), d.conversation(), true);
                } else {
                    db.sql("update public.push_state set send_after = clock_timestamp() + make_interval(secs => :s) where user_id = :u and conversation_id = :c")
                            .param("s", retrySeconds).param("u", d.user()).param("c", d.conversation()).update();
                }
            }
        } catch (RuntimeException e) {
            log.warn("Sending waiting pushes failed and will be tried again", e);
        }
    }

    /** True when the push is finished with (sent to at least one device, or there was nowhere to send); false to try again later. */
    private boolean deliver(UUID user, UUID conversation, int pending, UUID senderId, boolean mentioned) {
        record Dev(UUID id, String token) {}
        List<Dev> devices = db.sql("select id, fcm_token from public.user_devices where user_id = :u and is_active")
                .param("u", user).query((rs, n) -> new Dev(rs.getObject("id", UUID.class), rs.getString("fcm_token"))).list();
        if (devices.isEmpty()) {
            return true;
        }
        String title = senderId == null
                ? db.sql("select coalesce(name, 'New messages') from public.conversations where id = :c").param("c", conversation).query(String.class).single()
                : db.sql("select display_name from public.profiles where id = :s").param("s", senderId).query(String.class).optional().orElse("New message");
        // English for now: the web app can build its own text from the data fields.
        String body = mentioned ? "mentioned you" : senderId == null ? pending + " new messages" : pending == 1 ? "sent a message" : "sent " + pending + " messages";
        Map<String, String> data = new LinkedHashMap<>();
        data.put("conversation_id", conversation.toString());
        data.put("count", String.valueOf(pending));
        data.put("mention", String.valueOf(mentioned));
        String messageId = db.sql("select message_id from public.outbox_events where conversation_id = :c and event_type = 'message.created' order by id desc limit 1")
                .param("c", conversation).query(UUID.class).optional().map(UUID::toString).orElse("");
        data.put("message_id", messageId);
        data.put("chat_type", db.sql("select type from public.conversations where id = :c").param("c", conversation).query(String.class).single());
        Push push = new Push(title, body, data);
        boolean sent = false;
        List<UUID> dead = new ArrayList<>();
        for (Dev dev : devices) {
            Result r = sender.send(dev.token(), push);
            if (r == Result.SENT) {
                sent = true;
            } else if (r == Result.BAD_TOKEN) {
                dead.add(dev.id());
            }
        }
        if (!dead.isEmpty()) {
            db.sql("update public.user_devices set is_active = false where id in (:ids)").param("ids", dead).update();
        }
        // Nothing sent: retry only if some device just said "later"; if every device was dead there is nothing left to try.
        return sent || dead.size() == devices.size();
    }

    private void clear(UUID user, UUID conversation, boolean sent) {
        db.sql("update public.push_state set pending = 0, mentioned = false, sender_id = null, last_sent_at = case when :sent then clock_timestamp() else last_sent_at end"
                + " where user_id = :u and conversation_id = :c").param("sent", sent).param("u", user).param("c", conversation).update();
    }
}
