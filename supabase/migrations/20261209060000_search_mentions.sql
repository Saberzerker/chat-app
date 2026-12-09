-- S4-3: search inside a chat (Postgres full-text, 'simple' = no stemming so prefixes match) and @mentions.
alter table public.messages add column search_vector tsvector
    generated always as (to_tsvector('simple', coalesce(content, ''))) stored;
create index messages_search_idx on public.messages using gin (search_vector) where deleted_at is null;

-- Who a message @mentions: only people in the chat when it was sent. Rows go when the message is erased.
create table public.message_mentions (
    message_id uuid not null references public.messages (id) on delete cascade,
    user_id    uuid not null references public.profiles (id) on delete cascade,
    primary key (message_id, user_id)
);
create index message_mentions_user_idx on public.message_mentions (user_id);
alter table public.message_mentions enable row level security;
revoke all on table public.message_mentions from anon, authenticated, service_role;

-- push_state: a waiting push that holds a message mentioning the person (it may pass their do-not-disturb hours).
alter table public.push_state add column mentioned boolean not null default false;
