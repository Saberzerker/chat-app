-- S4-2: replies, threads and forwards.
-- "View thread" reads the replies of one root in order.
create index messages_thread_idx on public.messages (thread_root_id, seq) where thread_root_id is not null;

-- A forwarded copy is its own message and must outlive the original chat and sender: deleting either (a chat, a demo
-- account) only forgets where the copy came from, instead of being blocked by it.
alter table public.messages
    drop constraint messages_forwarded_from_user_id_fkey,
    drop constraint messages_forwarded_from_conversation_id_fkey,
    add constraint messages_forwarded_from_user_id_fkey foreign key (forwarded_from_user_id) references public.profiles (id) on delete set null,
    add constraint messages_forwarded_from_conversation_id_fkey foreign key (forwarded_from_conversation_id) references public.conversations (id) on delete set null;
