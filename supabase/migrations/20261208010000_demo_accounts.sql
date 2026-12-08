-- S2-2: the demo accounts. The names alice and bob belong to two fixed accounts (the ids below are also in the
-- server's DemoData), so a real person, for example a GitHub user called alice, can never take or block them.
-- Anyone who already holds one of the names is renamed first (their GitHub login is kept in github_username).
update public.profiles
   set username = left(username, 33) || '-' || left(replace(id::text, '-', ''), 5)
 where username in ('alice', 'bob')
   and id not in ('a11ce000-0000-4000-8000-000000000001', 'b0b00000-0000-4000-8000-000000000002');

alter table public.profiles
    add constraint profiles_demo_usernames check (
        (username <> 'alice' or id = 'a11ce000-0000-4000-8000-000000000001')
        and (username <> 'bob' or id = 'b0b00000-0000-4000-8000-000000000002'));
