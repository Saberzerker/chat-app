-- S4-1: files in chats. One row per file; the bytes live in one PRIVATE Storage bucket, "attachments".
-- Browsers get no policy on storage.objects (row security is on there and we add none), so with the publishable key or a
-- user's token they can neither list, read nor write the bucket. They only use links the server makes with the secret key.
-- Paths are "<uploader id>/<attachment id>" (+ ".thumb"): never the file name, so no path characters come from users.

create table public.attachments (
    id             uuid primary key default gen_random_uuid(),
    uploaded_by    uuid not null references public.profiles (id) on delete cascade,
    -- empty until the message is sent; the row goes with its message
    message_id     uuid references public.messages (id) on delete cascade,
    kind           text not null check (kind in ('image', 'video', 'audio', 'document')),
    path           text not null,
    thumbnail_path text,
    file_name      text not null check (char_length(file_name) between 1 and 150),
    mime_type      text not null,
    size_bytes     bigint not null check (size_bytes between 1 and 52428800), -- 50 MiB
    width          integer check (width > 0),
    height         integer check (height > 0),
    duration_ms    integer check (duration_ms >= 0),
    created_at     timestamptz not null default now()
);
-- Files of a message (every message list), and "does another row still use this file" (a forward shares the path).
create index attachments_message_id_idx on public.attachments (message_id);
create index attachments_path_idx on public.attachments (path);
create index attachments_thumbnail_path_idx on public.attachments (thumbnail_path) where thumbnail_path is not null;
-- Uploads never attached: counted per person and swept after a day.
create index attachments_unattached_idx on public.attachments (uploaded_by, created_at) where message_id is null;

alter table public.attachments enable row level security;
revoke all on table public.attachments from anon, authenticated, service_role;

-- The bucket. Storage's own file limit and type list are a second fence behind the server's checks.
-- (On a local database where Storage has not started yet, the schema is missing: supabase/config.toml creates the bucket there.)
do $$
begin
    if to_regclass('storage.buckets') is not null then
        insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
        values ('attachments', 'attachments', false, 52428800, array[
            'image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm',
            'audio/mpeg', 'audio/wav', 'audio/mp4', 'audio/x-m4a', 'application/pdf', 'application/msword',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'text/plain'])
        on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
            allowed_mime_types = excluded.allowed_mime_types;
    end if;
end $$;
