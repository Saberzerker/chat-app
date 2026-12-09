-- S4-4: private folders (A12). Archive needs no table: conversation_members.archived_at already exists.
-- position is 0, 1, 2... per user with no gaps; Spring renumbers under a lock on the user's profile row, so two
-- devices reordering at once end in one consistent order (no unique constraint: it would fight the renumbering).
-- Deleting a folder or a chat removes only the links (cascade), never a chat or a member row.

create table public.chat_folders (
    id         uuid primary key default gen_random_uuid(),
    user_id    uuid not null references public.profiles (id) on delete cascade,
    name       text not null check (char_length(name) between 1 and 30),
    position   integer not null check (position >= 0),
    created_at timestamptz not null default now()
);
-- The list is read per user in position order.
create index chat_folders_user_id_position_idx on public.chat_folders (user_id, position);

create table public.chat_folder_items (
    folder_id       uuid not null references public.chat_folders (id) on delete cascade,
    conversation_id uuid not null references public.conversations (id) on delete cascade,
    primary key (folder_id, conversation_id)
);
-- "Which folders hold this chat" and the cascade from a chat.
create index chat_folder_items_conversation_id_idx on public.chat_folder_items (conversation_id);

-- Locked like the other tables: only Spring (the owner), which checks the owner of every folder in code.
alter table public.chat_folders      enable row level security;
alter table public.chat_folder_items enable row level security;
revoke all on table public.chat_folders, public.chat_folder_items from anon, authenticated, service_role;
