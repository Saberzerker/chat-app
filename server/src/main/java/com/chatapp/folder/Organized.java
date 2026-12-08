package com.chatapp.folder;

import java.util.Map;
import java.util.UUID;

/**
 * Published once, after a folder or archive change is committed (never for a call that changed nothing). RealtimeAnnouncer
 * sends it to that one person's {@code user:{id}} channel (their other devices) as {@code event} with {@code payload}:
 * folder.updated {reason, folders}, folder.chat_updated {folder_id, conversation_id, in_folder},
 * archive.updated {conversation_id, archived_at}.
 */
public record Organized(UUID userId, String event, Map<String, Object> payload) {}
