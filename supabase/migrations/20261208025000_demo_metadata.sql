-- Alice and Bob are shared by every visitor, and Supabase's own PUT /auth/v1/user lets a logged-in visitor store any
-- amount of user_metadata on them. Supabase copies user_metadata into every access token, so a big one pushes tokens
-- past Tomcat's 8 KB header limit and locks everyone out of that account. These accounts never need user_metadata
-- (the server reads the profile table), so it is kept empty. Only these two fixed ids (the same as the server's
-- DemoData): GitHub and Google logins write the metadata they need for everyone else.
--
-- A trigger on auth.users is the documented way to run our code on user changes, and works for the postgres role on
-- a hosted project (Supabase owns auth.users, but allows triggers on it). The function does not touch any table, so
-- it needs no special rights; Supabase's auth role only needs to be allowed to run it.
-- This file has the timestamp 025000 so later stages' migrations still run after it.

create schema if not exists private;
grant usage on schema private to supabase_auth_admin;

create or replace function private.empty_demo_user_metadata()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    new.raw_user_meta_data := '{}'::jsonb;
    return new;
end;
$$;

revoke execute on function private.empty_demo_user_metadata() from public, anon, authenticated;
grant execute on function private.empty_demo_user_metadata() to supabase_auth_admin;

create trigger demo_user_metadata_stays_empty
    before insert or update of raw_user_meta_data on auth.users
    for each row
    when (new.id in ('a11ce000-0000-4000-8000-000000000001', 'b0b00000-0000-4000-8000-000000000002'))
    execute function private.empty_demo_user_metadata();

-- Metadata that is already there (the attack may have happened before this migration).
update auth.users
   set raw_user_meta_data = '{}'::jsonb
 where id in ('a11ce000-0000-4000-8000-000000000001', 'b0b00000-0000-4000-8000-000000000002')
   and raw_user_meta_data is distinct from '{}'::jsonb;
