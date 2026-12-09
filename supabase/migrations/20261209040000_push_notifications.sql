-- S4-7: push notifications. user_devices holds one row per browser/phone that allowed pushes (no row = no pushes).
-- push_state holds, per person and chat, the messages waiting for one grouped push: counts and ids only, never text.
-- Locked like the other tables: Spring (the owner) only.

create table public.user_devices (
    id           uuid primary key default gen_random_uuid(),
    user_id      uuid not null references public.profiles (id) on delete cascade,
    fcm_token    text not null unique check (char_length(fcm_token) between 1 and 4096),
    device_type  text not null check (device_type in ('android', 'ios', 'web')),
    -- False once Firebase says the token is dead (logged out, app removed); never sent to again.
    is_active    boolean not null default true,
    -- Refreshed while the app is open: a device seen in the last two minutes counts as online.
    last_seen_at timestamptz not null default now()
);
create index user_devices_user_id_idx on public.user_devices (user_id);

create table public.push_state (
    user_id          uuid not null references public.profiles (id) on delete cascade,
    conversation_id  uuid not null references public.conversations (id) on delete cascade,
    -- The newest outbox event counted; Kafka delivers at least once, so an event at or below this is ignored.
    last_event_id    bigint not null,
    -- Messages waiting for the next push (0 = nothing waiting).
    pending          int not null default 0,
    -- Who sent them; null when more than one person did.
    sender_id        uuid,
    first_at         timestamptz not null default now(),
    send_after       timestamptz not null default now(),
    last_sent_at     timestamptz,
    primary key (user_id, conversation_id)
);
create index push_state_due_idx on public.push_state (send_after) where pending > 0;

alter table public.user_devices enable row level security;
alter table public.push_state enable row level security;
revoke all on table public.user_devices, public.push_state from anon, authenticated, service_role;
