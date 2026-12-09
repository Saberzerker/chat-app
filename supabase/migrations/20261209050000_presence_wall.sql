-- S2-17: presence follows the sandbox wall. Sharing an active chat is not enough to hear someone's online status:
-- both must be on the same side (private.same_sandbox). Chats cannot cross the wall, so this is a second lock.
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
                         and theirs.user_id = substr(topic, 10)::uuid and theirs.left_at_seq is null
                         and private.same_sandbox(mine.user_id, theirs.user_id))
        else false
    end
$$;
