-- S4-6: the outbox. Every change a background consumer (push notifications, translation) needs leaves a row here, written
-- by a trigger in the SAME transaction as the change, so a row exists if and only if the change was saved, whichever
-- code path made it. The server's publisher sends unsent rows to Kafka in id order and sets published_at.
-- IDs and kinds only, never message text (a deleted message must not live on in Kafka).

create table public.outbox_events (
    id               bigint generated always as identity primary key,
    event_type       text not null check (event_type in ('message.created', 'message.edited', 'message.deleted', 'member.added', 'member.removed')),
    conversation_id  uuid not null references public.conversations (id) on delete cascade,
    -- Set on message.* events.
    message_id       uuid,
    -- message.*: the sender. member.*: the person added or removed.
    user_id          uuid,
    -- message.created only: text, media or system.
    kind             text,
    created_at       timestamptz not null default clock_timestamp(),
    published_at     timestamptz
);
-- The publisher reads the unsent rows in id order; the cleanup reads by age.
create index outbox_events_unsent_idx on public.outbox_events (id) where published_at is null;
create index outbox_events_published_idx on public.outbox_events (published_at) where published_at is not null;

-- Locked like the other tables: Spring (the owner) only.
alter table public.outbox_events enable row level security;
revoke all on table public.outbox_events from anon, authenticated, service_role;

-- Ids are handed out inside the writing transaction, which already holds the conversation row lock (sends, edits, leaves
-- all take it), so within one conversation the ids follow commit order.
create function public.outbox_message_event() returns trigger language plpgsql set search_path = '' as $$
begin
    if tg_op = 'INSERT' then
        insert into public.outbox_events (event_type, conversation_id, message_id, user_id, kind)
        values ('message.created', new.conversation_id, new.id, new.sender_id, new.kind);
    elsif old.deleted_at is null and new.deleted_at is not null then
        insert into public.outbox_events (event_type, conversation_id, message_id, user_id, kind)
        values ('message.deleted', new.conversation_id, new.id, new.sender_id, new.kind);
    elsif new.deleted_at is null and new.edited_at is distinct from old.edited_at then
        insert into public.outbox_events (event_type, conversation_id, message_id, user_id, kind)
        values ('message.edited', new.conversation_id, new.id, new.sender_id, new.kind);
    end if;
    return null;
end $$;
create trigger messages_outbox after insert or update on public.messages
    for each row execute function public.outbox_message_event();

create function public.outbox_member_event() returns trigger language plpgsql set search_path = '' as $$
begin
    if tg_op = 'INSERT' or (old.left_at_seq is not null and new.left_at_seq is null) then
        insert into public.outbox_events (event_type, conversation_id, user_id) values ('member.added', new.conversation_id, new.user_id);
    elsif old.left_at_seq is null and new.left_at_seq is not null then
        insert into public.outbox_events (event_type, conversation_id, user_id) values ('member.removed', new.conversation_id, new.user_id);
    end if;
    return null;
end $$;
create trigger conversation_members_outbox after insert or update on public.conversation_members
    for each row execute function public.outbox_member_event();
