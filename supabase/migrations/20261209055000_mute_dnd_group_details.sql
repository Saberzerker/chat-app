-- S4-13: mute a chat (per member), do-not-disturb hours (per profile), group description and photo.
-- 'infinity' in muted_until means muted until the person unmutes.
alter table public.conversation_members add column muted_until timestamptz;

-- dnd (the switch) already exists. With hours set the switch only silences pushes inside the window; without hours, always.
alter table public.profiles
    add column dnd_from time,
    add column dnd_until time,
    add column dnd_timezone text not null default 'UTC' check (char_length(dnd_timezone) <= 64),
    add column dnd_allow_mentions boolean not null default true,
    add constraint profiles_dnd_hours_check check ((dnd_from is null and dnd_until is null) or (dnd_from <> dnd_until));

-- avatar_path (group photo: a path in the private bucket, <uploader id>/<photo id>) exists already.
alter table public.conversations
    add column description text check (char_length(description) <= 200);

-- One photo file belongs to one group.
create unique index conversations_avatar_path_key on public.conversations (avatar_path) where avatar_path is not null;
