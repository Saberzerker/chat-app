-- Typing and online status (S3-4). Browsers still never SEND anything except their own presence.
--   chat:{conversation id}      broadcast, listen only: Spring relays typing here (it knows who typed from the login token)
--   presence:{user id}          presence: only that user may track on it, so the channel name proves who is online;
--                               only people who share a chat with them may listen
-- Realtime checks these policies when a channel is joined (and again when the connection's token changes); an open
-- channel keeps its answer until the token is replaced or expires (at most jwt_expiry, 1 hour).

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- Our tables are locked from browsers, so the policy asks through this function. It is not callable over the Data
-- API (schema `private` is not exposed). Both lookups are index lookups: user_id index, then the primary key.
create or replace function private.can_listen(topic text) returns boolean
language sql stable security definer set search_path = '' as $$
    select case
        when topic ~ '^chat:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
            exists (select 1 from public.conversation_members m
                    where m.conversation_id = substr(topic, 6)::uuid and m.user_id = (select auth.uid()) and m.left_at_seq is null)
        when topic ~ '^presence:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
            substr(topic, 10)::uuid = (select auth.uid())
            or exists (select 1 from public.conversation_members mine
                       join public.conversation_members theirs on theirs.conversation_id = mine.conversation_id
                       where mine.user_id = (select auth.uid()) and mine.left_at_seq is null
                         and theirs.user_id = substr(topic, 10)::uuid and theirs.left_at_seq is null)
        else false
    end
$$;
revoke all on function private.can_listen(text) from public, anon;
grant execute on function private.can_listen(text) to authenticated;

drop policy if exists "listen to chats I am in" on realtime.messages;
drop policy if exists "see presence of people I share a chat with" on realtime.messages;
drop policy if exists "track own presence" on realtime.messages;
drop policy if exists "browsers never send" on realtime.messages;
drop policy if exists "browsers send only their own presence" on realtime.messages;

create policy "listen to chats I am in"
on realtime.messages for select to authenticated
using (
    realtime.messages.extension = 'broadcast'
    and (select realtime.topic()) like 'chat:%'
    and private.can_listen((select realtime.topic()))
);

create policy "see presence of people I share a chat with"
on realtime.messages for select to authenticated
using (
    realtime.messages.extension = 'presence'
    and (select realtime.topic()) like 'presence:%'
    and private.can_listen((select realtime.topic()))
);

create policy "track own presence"
on realtime.messages for insert to authenticated
with check (
    realtime.messages.extension = 'presence'
    and (select realtime.topic()) = 'presence:' || (select auth.uid())::text
);

-- Replaces S2-4's "deny every browser send" guard. Still restrictive, so a permissive insert policy added later (for
-- example in the dashboard) can never let a browser send a broadcast or track on someone else's channel.
create policy "browsers send only their own presence"
on realtime.messages as restrictive for insert to anon, authenticated
with check (
    realtime.messages.extension = 'presence'
    and (select realtime.topic()) = 'presence:' || (select auth.uid())::text
);
