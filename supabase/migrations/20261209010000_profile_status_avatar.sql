-- Profile status line (like bio) and a guard: a profile photo is only ever a GitHub avatar address.
alter table public.profiles
    add column status text check (char_length(status) <= 80),
    -- Stage 4 relaxes this check to allow uploaded photo paths; ProfileService.syncAvatar already keeps non-GitHub photos.
    add constraint profiles_avatar_github_only
        check (avatar_path is null or (char_length(avatar_path) <= 300
               and avatar_path ~ '^https://avatars\.githubusercontent\.com/[A-Za-z0-9._~/%-]+(\?[A-Za-z0-9._~%=&-]*)?$')),
    add constraint profiles_github_username_shape check (github_username is null or github_username ~ '^[a-z0-9][a-z0-9-]{0,38}$');
