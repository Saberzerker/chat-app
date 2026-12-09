-- S2-15: removes the old shared Alice and Bob (fixed ids, see 20261208010000) with every chat they were in.
-- Real people lose only their chats with those two. Safe to run when they are already gone.
delete from public.conversations
 where created_by in ('a11ce000-0000-4000-8000-000000000001', 'b0b00000-0000-4000-8000-000000000002')
    or id in (select conversation_id from public.conversation_members
               where user_id in ('a11ce000-0000-4000-8000-000000000001', 'b0b00000-0000-4000-8000-000000000002'))
    or id in (select conversation_id from public.messages
               where sender_id in ('a11ce000-0000-4000-8000-000000000001', 'b0b00000-0000-4000-8000-000000000002'));

delete from public.profiles
 where id in ('a11ce000-0000-4000-8000-000000000001', 'b0b00000-0000-4000-8000-000000000002');

-- Supabase deletes the login sessions and identities along with the account.
delete from auth.users
 where id in ('a11ce000-0000-4000-8000-000000000001', 'b0b00000-0000-4000-8000-000000000002');
