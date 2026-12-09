-- P-6: "Delete chat" for me. The member row remembers where the person cleared the chat; they never see messages at or
-- below cleared_seq again (Members.sees). hidden_at keeps the chat out of their list until a newer message arrives.
-- Constant defaults: adding these columns does not rewrite the table.
alter table public.conversation_members
    add column cleared_seq bigint not null default 0 check (cleared_seq >= 0),
    add column hidden_at   timestamptz;
