-- Realtime privacy (S2-4). Browsers may only LISTEN, and only to their own private channel `user:{their id}`.
-- Spring announces new messages from the server with the secret key (which bypasses these policies), so no policy
-- may ever allow a browser to send. Policies on realtime.messages are the one thing Supabase lets `postgres` change
-- in the realtime schema (do NOT add ALTER TABLE ... ENABLE ROW LEVEL SECURITY there: it is already on, and the
-- statement fails with 42501 on the live project).
--
-- Realtime tries each action against these policies and rolls it back, so it stores nothing in realtime.messages.
-- No other table privileges are changed: Realtime itself needs them for that check.

drop policy if exists "listen to own user channel only" on realtime.messages;
drop policy if exists "browsers never send" on realtime.messages;

-- Allows: receive broadcast on exactly `user:<my id>`. `extension = 'broadcast'` also keeps presence out.
create policy "listen to own user channel only"
on realtime.messages
for select
to authenticated
using (
    realtime.messages.extension = 'broadcast'
    and (select realtime.topic()) = 'user:' || (select auth.uid())::text
);

-- A restrictive policy must pass in addition to every permissive one, so even a permissive insert policy added
-- later (for example in the dashboard) cannot let a browser send or track presence.
create policy "browsers never send"
on realtime.messages
as restrictive
for insert
to anon, authenticated
with check (false);

-- Postgres Changes: our tables must never be published. Row security and the revoked grants already stop the data,
-- but Realtime can still send a value-less "this row changed" signal for a published table. Drop them if someone
-- (the dashboard's per-table Realtime switch) ever added them; a fresh database has none, so this does nothing.
do $$
declare t text;
begin
    foreach t in array array['profiles', 'conversations', 'conversation_members', 'messages'] loop
        if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
            execute format('alter publication supabase_realtime drop table public.%I', t);
        end if;
    end loop;
exception when insufficient_privilege then
    -- Cannot happen on a standard project (postgres owns this publication); never let it stop the policies above.
    raise notice 'could not check the supabase_realtime publication: remove our tables from it by hand if they are listed';
end $$;
