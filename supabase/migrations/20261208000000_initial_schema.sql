-- Stage 2 start: the four tables for 1-1 chat (design doc, E) Data Model).
-- Only Spring (connected as the database owner) reads or writes them. Browsers never do:
-- see the lock-down at the end of this file.

create table public.profiles (
    id                uuid primary key references auth.users (id) on delete cascade,
    -- Always lower-case, so uniqueness ignores case.
    username          text not null unique check (username ~ '^[a-z0-9][a-z0-9_-]{0,38}$'),
    -- Taken from the GitHub identity Supabase stores, never from user_metadata (users can edit that).
    github_username   text,
    display_name      text not null check (char_length(display_name) between 1 and 50),
    avatar_path       text,
    bio               text check (char_length(bio) <= 300),
    dnd_message       text check (char_length(dnd_message) <= 200),
    app_language      text not null default 'en',
    message_language  text,
    dnd               boolean not null default false,
    last_seen_at      timestamptz,
    created_at        timestamptz not null default now()
);

create table public.conversations (
    id               uuid primary key default gen_random_uuid(),
    type             text not null check (type in ('direct', 'group', 'repo', 'secret')),
    name             text,
    avatar_path      text,
    direct_key       text unique,
    history_open     boolean not null default false,
    last_seq         bigint not null default 0,
    created_by       uuid not null references public.profiles (id),
    created_at       timestamptz not null default now(),
    last_message_at  timestamptz
);

create table public.conversation_members (
    conversation_id   uuid not null references public.conversations (id) on delete cascade,
    user_id           uuid not null references public.profiles (id) on delete cascade,
    role              text not null default 'member' check (role in ('member', 'admin')),
    history_from_seq  bigint not null default 1,
    left_at_seq       bigint,
    delivered_seq     bigint not null default 0,
    read_seq          bigint not null default 0,
    device_key_id     uuid,
    archived_at       timestamptz,
    joined_at         timestamptz not null default now(),
    primary key (conversation_id, user_id)
);
create index conversation_members_user_id_idx on public.conversation_members (user_id);

create table public.messages (
    id                              uuid primary key default gen_random_uuid(),
    conversation_id                 uuid not null references public.conversations (id) on delete cascade,
    sender_id                       uuid not null references public.profiles (id),
    seq                             bigint not null,
    client_id                       uuid not null,
    kind                            text not null default 'text' check (kind in ('text', 'media', 'system')),
    content                         text,
    ciphertext                      text,
    reply_to_id                     uuid references public.messages (id),
    thread_root_id                  uuid references public.messages (id),
    forwarded_from_user_id          uuid references public.profiles (id),
    forwarded_from_conversation_id  uuid references public.conversations (id),
    archive_id                      uuid,
    has_link                        boolean not null default false,
    has_code                        boolean not null default false,
    created_at                      timestamptz not null default now(),
    edited_at                       timestamptz,
    deleted_at                      timestamptz,
    unique (conversation_id, seq),
    unique (sender_id, client_id)
);

-- Lock-down: the Data API (PostgREST) must not reach these tables with the publishable key,
-- a user's token or the secret key. No grants means "permission denied"; row level security
-- with no policies is a second lock if a grant is ever added by mistake.
alter table public.profiles             enable row level security;
alter table public.conversations        enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages             enable row level security;

revoke all on table public.profiles, public.conversations,
                    public.conversation_members, public.messages
    from anon, authenticated, service_role;

-- Later tables created by migrations start locked too.
alter default privileges for role postgres in schema public
    revoke all on tables from anon, authenticated, service_role;
