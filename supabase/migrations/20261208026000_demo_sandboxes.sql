-- S2-15: every demo visitor gets a private Alice and Bob (a "sandbox") instead of two shared accounts.
-- profiles.sandbox_id is null for real people. Everything that finds or links people asks private.same_sandbox(a, b),
-- which is true only when both profiles exist and have the same sandbox_id (null = null), so a sandbox never
-- meets a real person or another sandbox.

create table public.demo_sandboxes (
    id               uuid primary key default gen_random_uuid(),
    created_at       timestamptz not null default now(),
    -- Moved forward by every demo login. A sandbox with no login and no message for 24 hours, or no keys left, is deleted.
    last_used_at     timestamptz not null default now(),
    -- sha-256 of the share link's token; null until someone presses "share". Only the hash is kept.
    share_token_hash text unique,
    -- The two Supabase accounts. Chosen before the accounts are made, so a crash never loses track of them.
    alice_id         uuid not null,
    bob_id           uuid not null
);
create index demo_sandboxes_last_used_idx on public.demo_sandboxes (last_used_at);

-- One row per browser that may use a sandbox: the cookie holds a random key, only its sha-256 is stored here.
create table public.demo_sandbox_keys (
    key_hash    text primary key,
    sandbox_id  uuid not null references public.demo_sandboxes (id) on delete cascade
);
create index demo_sandbox_keys_sandbox_idx on public.demo_sandbox_keys (sandbox_id);

-- One row per sandbox made in the last hour, for the per-address limit. Kept apart from the sandbox, so logging out
-- (which deletes the sandbox) does not hand the visitor a fresh allowance. Older rows are deleted as new ones come.
create table public.demo_sandbox_starts (
    sandbox_id  uuid primary key,
    -- Keyed hash of the visitor's IP address, never the address itself.
    ip_hash     text not null,
    created_at  timestamptz not null default now()
);
create index demo_sandbox_starts_ip_idx on public.demo_sandbox_starts (ip_hash, created_at);

alter table public.demo_sandbox_starts enable row level security;
alter table public.demo_sandboxes     enable row level security;
alter table public.demo_sandbox_keys  enable row level security;
revoke all on table public.demo_sandboxes, public.demo_sandbox_keys, public.demo_sandbox_starts from anon, authenticated, service_role;

alter table public.profiles add column sandbox_id uuid references public.demo_sandboxes (id) on delete cascade;
create index profiles_sandbox_id_idx on public.profiles (sandbox_id) where sandbox_id is not null;

-- The one wall rule. Not reachable from browsers (private schema, no grants).
create schema if not exists private;
create function private.same_sandbox(a uuid, b uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
    select exists (
        select 1
        from public.profiles x join public.profiles y on y.id = b
        where x.id = a and x.sandbox_id is not distinct from y.sandbox_id);
$$;
revoke execute on function private.same_sandbox(uuid, uuid) from public, anon, authenticated;

-- The shared Alice and Bob are gone, so their reserved names are free again.
alter table public.profiles drop constraint profiles_demo_usernames;

-- user_metadata is user-editable and copied into every token (see 20261208025000): keep it empty for every sandbox
-- account. The server marks them in app_metadata, which users cannot edit.
drop trigger demo_user_metadata_stays_empty on auth.users;
create trigger demo_user_metadata_stays_empty
    before insert or update of raw_user_meta_data on auth.users
    for each row
    when (new.raw_app_meta_data ->> 'demo_sandbox' is not null)
    execute function private.empty_demo_user_metadata();
