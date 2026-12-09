-- SQL-level tests for the Realtime policies (S3-4). Run by tests/e2e/realtime-rules-sql.spec.ts inside one transaction that
-- is rolled back. Realtime asks the same question we ask here: as role authenticated, with the topic set, may this
-- row be read (join and listen) or inserted (send / track)? Every refusal has a control beside it that is allowed.
begin;

create function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
    perform set_config('request.jwt.claim.sub', u::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
end $$;

-- May `u` listen on `topic` for `ext`? Plants a row as the owner, then reads it as the user.
create function pg_temp.can_read(u uuid, t text, ext text) returns boolean language plpgsql as $$
declare n int;
begin
    perform set_config('role', 'postgres', true);
    delete from realtime.messages where topic = t;
    insert into realtime.messages (topic, extension, payload, private) values (t, ext, '{}', true);
    perform pg_temp.as_user(u);
    perform set_config('realtime.topic', t, true);
    select count(*) into n from realtime.messages where topic = t and extension = ext;
    perform set_config('role', 'postgres', true);
    return n > 0;
end $$;

-- May `u` insert (send or track) on `topic` for `ext`?
create function pg_temp.can_write(u uuid, t text, ext text) returns boolean language plpgsql as $$
begin
    perform pg_temp.as_user(u);
    perform set_config('realtime.topic', t, true);
    begin
        insert into realtime.messages (topic, extension, payload, private) values (t, ext, '{}', true);
    exception when insufficient_privilege then
        perform set_config('role', 'postgres', true);
        return false;
    end;
    perform set_config('role', 'postgres', true);
    return true;
end $$;

create function pg_temp.check(what text, ok boolean) returns void language plpgsql as $$
begin
    if not ok then raise exception 'FAILED: %', what; end if;
end $$;

-- Fixtures: ann and bob share a direct chat; cat is in a group with ann only; dan shares nothing; eve left ann's group.
create temp table u (name text primary key, id uuid default gen_random_uuid());
insert into u (name) values ('ann'), ('bob'), ('cat'), ('dan'), ('eve');
insert into auth.users (id, instance_id, aud, role, email) select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', name || '@x.test' from u;
insert into public.profiles (id, username, display_name) select id, name || '_t', name from u;
create temp table c (name text primary key, id uuid default gen_random_uuid());
insert into c (name) values ('direct'), ('group');
insert into public.conversations (id, type, created_by, direct_key) select id, name::text, (select id from u where name = 'ann'), case when name = 'direct' then id::text end from c;
insert into public.conversation_members (conversation_id, user_id, left_at_seq)
select (select id from c where name = 'direct'), id, null from u where name in ('ann', 'bob');
insert into public.conversation_members (conversation_id, user_id, left_at_seq)
select (select id from c where name = 'group'), id, case when name = 'eve' then 0 end from u where name in ('ann', 'cat', 'eve');

do $$
declare
    ann uuid = (select id from u where name = 'ann'); bob uuid = (select id from u where name = 'bob');
    cat uuid = (select id from u where name = 'cat'); dan uuid = (select id from u where name = 'dan');
    eve uuid = (select id from u where name = 'eve');
    direct text = 'chat:' || (select id from c where name = 'direct');
    grp text = 'chat:' || (select id from c where name = 'group');
begin
    -- chat:{id} typing channel: members listen, everyone else (and anyone who left) does not.
    perform pg_temp.check('control: a member listens on their chat', pg_temp.can_read(ann, direct, 'broadcast'));
    perform pg_temp.check('control: the other member listens too', pg_temp.can_read(bob, direct, 'broadcast'));
    perform pg_temp.check('a non-member cannot listen on the chat', not pg_temp.can_read(cat, direct, 'broadcast'));
    perform pg_temp.check('a stranger cannot listen on the group', not pg_temp.can_read(dan, grp, 'broadcast'));
    perform pg_temp.check('control: group members listen', pg_temp.can_read(cat, grp, 'broadcast') and pg_temp.can_read(ann, grp, 'broadcast'));
    perform pg_temp.check('someone who left the group cannot listen', not pg_temp.can_read(eve, grp, 'broadcast'));
    perform pg_temp.check('a made-up chat id has nobody', not pg_temp.can_read(ann, 'chat:' || gen_random_uuid(), 'broadcast'));
    perform pg_temp.check('a malformed topic is refused, not an error', not pg_temp.can_read(ann, 'chat:not-a-uuid', 'broadcast')
        and not pg_temp.can_read(ann, 'chat:', 'broadcast') and not pg_temp.can_read(ann, upper(direct), 'broadcast'));
    perform pg_temp.check('presence on a chat channel is refused to members', not pg_temp.can_read(ann, direct, 'presence'));

    -- Nobody can send on chat:{id} or user:{id}: not as a member, not as anything.
    perform pg_temp.check('a member cannot send a broadcast on their chat', not pg_temp.can_write(ann, direct, 'broadcast'));
    perform pg_temp.check('a member cannot track presence on their chat', not pg_temp.can_write(ann, direct, 'presence'));
    perform pg_temp.check('nobody sends on their own user channel (S2-4)', not pg_temp.can_write(ann, 'user:' || ann, 'broadcast'));
    perform pg_temp.check('nobody sends on another user channel (S2-4)', not pg_temp.can_write(ann, 'user:' || bob, 'broadcast'));
    perform pg_temp.check('nobody can forge a broadcast on presence', not pg_temp.can_write(ann, 'presence:' || ann, 'broadcast'));

    -- presence:{user id}: only the owner tracks; only people who share an active chat listen.
    perform pg_temp.check('control: a person tracks on their own presence channel', pg_temp.can_write(ann, 'presence:' || ann, 'presence'));
    perform pg_temp.check('nobody tracks as someone else, even a chat mate', not pg_temp.can_write(ann, 'presence:' || bob, 'presence'));
    perform pg_temp.check('a stranger cannot track as someone else', not pg_temp.can_write(dan, 'presence:' || ann, 'presence'));
    perform pg_temp.check('control: you hear your own status (other devices)', pg_temp.can_read(ann, 'presence:' || ann, 'presence'));
    perform pg_temp.check('control: a chat mate hears your status', pg_temp.can_read(bob, 'presence:' || ann, 'presence') and pg_temp.can_read(ann, 'presence:' || bob, 'presence'));
    perform pg_temp.check('control: a group mate hears your status', pg_temp.can_read(cat, 'presence:' || ann, 'presence'));
    perform pg_temp.check('someone sharing no chat cannot hear your status', not pg_temp.can_read(dan, 'presence:' || ann, 'presence'));
    perform pg_temp.check('two people who only share chats with a third cannot hear each other', not pg_temp.can_read(bob, 'presence:' || cat, 'presence'));
    perform pg_temp.check('someone who left the only shared chat cannot hear your status', not pg_temp.can_read(eve, 'presence:' || ann, 'presence'));
    perform pg_temp.check('and you cannot hear theirs', not pg_temp.can_read(ann, 'presence:' || eve, 'presence'));
    perform pg_temp.check('presence is not readable as broadcast', not pg_temp.can_read(bob, 'presence:' || ann, 'broadcast'));

    -- The function is not reachable by the public or the publishable key.
    perform pg_temp.check('anon cannot call the membership function', not has_function_privilege('anon', 'private.can_listen(text)', 'execute'));
    perform pg_temp.check('control: authenticated can', has_function_privilege('authenticated', 'private.can_listen(text)', 'execute'));
end $$;

-- The lookups use indexes (planner told not to scan): user_id index, then the primary key.
create temp table plan (line text);
do $$
declare l text;
begin
    perform set_config('enable_seqscan', 'off', true);
    for l in execute 'explain select exists (select 1 from public.conversation_members mine join public.conversation_members theirs on theirs.conversation_id = mine.conversation_id where mine.user_id = gen_random_uuid() and mine.left_at_seq is null and theirs.user_id = gen_random_uuid() and theirs.left_at_seq is null)' loop
        insert into plan values (l);
    end loop;
    perform pg_temp.check('the shared-chat lookup uses indexes only', not exists (select 1 from plan where line ilike '%seq scan%') and exists (select 1 from plan where line ilike '%index%'));
    perform set_config('enable_seqscan', 'on', true);
end $$;

rollback;
select 'realtime rules: all passed';
