-- Stage 5: repo activity (design doc, E) tables 14 and 15).
-- Only Spring (the database owner) reads or writes these.

alter table public.repo_rooms
    -- Last time a member opened the Activity tab or refreshed: decides how often the room is checked.
    add column last_viewed_at  timestamptz not null default now(),
    -- Null until the first check has recorded what is already there (that check posts nothing to the chat).
    add column baselined_at    timestamptz,
    -- A check in progress holds this until it ends; if the server dies the lease simply runs out.
    add column checking_until  timestamptz,
    -- The repo went private or away: never checked again. Saved activity stays.
    add column unavailable_at  timestamptz,
    -- GitHub's ETag per list ("pulls", "issues", ...), so an unchanged list is a free 304.
    add column etags           jsonb not null default '{}';

create table public.repo_activity (
    id               bigint generated always as identity primary key,
    conversation_id  uuid not null references public.repo_rooms (conversation_id) on delete cascade,
    -- Unique per room: "pr:12:merged", "build:99:1", "release:5", "branch:feature/x". Blocks duplicates, even from two checks at once.
    github_id        text not null check (char_length(github_id) <= 400),
    kind             text not null check (kind in ('pr', 'branch', 'issue', 'build', 'release')),
    -- opened, merged, closed, created, published, or a build's result (success, failure, ...);
    -- 'existing' marks a branch that was already there at the first check: remembered, never shown.
    action           text not null check (char_length(action) between 1 and 40),
    title            text check (char_length(title) <= 300),
    url              text check (char_length(url) <= 600),
    actor            text check (char_length(actor) <= 100),
    happened_at      timestamptz not null,
    unique (conversation_id, github_id)
);

-- The Activity tab: newest first, one page at a time.
create index repo_activity_room_idx on public.repo_activity (conversation_id, happened_at desc, id desc) where action <> 'existing';

alter table public.repo_activity enable row level security;
revoke all on table public.repo_activity from anon, authenticated, service_role;
