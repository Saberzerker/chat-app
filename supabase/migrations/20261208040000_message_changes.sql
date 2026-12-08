-- S3-3: edit and delete. A per-chat change counter lets an offline device ask "what was edited or deleted since N".
-- conversations.change_seq rises by one on every edit or delete (taken under the same row lock as sends, so numbers
-- are in commit order, with no gaps); the changed message remembers the number it got last.
alter table public.conversations add column change_seq bigint not null default 0;
alter table public.messages      add column changed_seq bigint;

create index messages_changed_idx on public.messages (conversation_id, changed_seq) where changed_seq is not null;
