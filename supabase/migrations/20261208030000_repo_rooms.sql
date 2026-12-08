-- Stage 5: repo rooms and "ask to join" (design doc, E) tables 14 and 16).
-- Same lock-down as the other tables: only Spring (the database owner) reads or writes them.

create table public.repo_rooms (
    conversation_id  uuid primary key references public.conversations (id) on delete cascade,
    repo_owner       text not null check (char_length(repo_owner) between 1 and 39),
    repo_name        text not null check (char_length(repo_name) between 1 and 100),
    -- True when the creator's GitHub login (set by GitHub login, never editable) is the repo's owner.
    owner_verified   boolean not null default false,
    last_checked_at  timestamptz
);

create table public.join_requests (
    id               uuid primary key default gen_random_uuid(),
    conversation_id  uuid not null references public.repo_rooms (conversation_id) on delete cascade,
    user_id          uuid not null references public.profiles (id) on delete cascade,
    status           text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'withdrawn')),
    -- A withdrawn request stays as a row, so it still counts toward the daily limit.
    created_at       timestamptz not null default now(),
    decided_at       timestamptz,
    decided_by       uuid references public.profiles (id) on delete set null
);

-- One open request per person and room, enforced by the database so two taps at once cannot make two.
create unique index join_requests_one_pending_idx on public.join_requests (conversation_id, user_id) where status = 'pending';
-- "Requests waiting in this room" and "what has this person asked recently".
create index join_requests_room_status_idx on public.join_requests (conversation_id, status, created_at);
create index join_requests_user_idx on public.join_requests (user_id, created_at);
create index conversations_creator_idx on public.conversations (created_by, created_at) where type = 'repo';

alter table public.repo_rooms     enable row level security;
alter table public.join_requests  enable row level security;
revoke all on table public.repo_rooms, public.join_requests from anon, authenticated, service_role;
