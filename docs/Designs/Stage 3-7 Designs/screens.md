# Screens: Stages 3 to 7

Phone files are in `phone/` (390 × 844), desktop files in `desktop/` (1440 × 900). A file name starts with the stage and a running number; the part after it is the same on both devices, but the running number can differ, so look files up by title. Screenshots have the same names under `screenshots/`. "Not drawn yet" means the target screen is not part of this handoff.

## Stage 3: Chat basics

| Title | Phone file | Desktop file | Purpose | Buttons and where they lead |
|---|---|---|---|---|
| New group, pick members | `301-new-group-pick-members` | `301-new-group-pick-members` | Choose members for a new group; chosen people show as chips at the top. | Chips: remove a person. **Continue** → name step. **Cancel** → chat list. |
| New group, name it | `302-new-group-name-it` | `302-new-group-name-it` | Name the group, add a photo and an optional description, then create it. | **Back** → members. **Create group** → `group chat`. |
| Group info | `303-group-info` | `303-group-info-panel` | Group details: actions, members, add members, edit, leave. | **Mute / Search / Notes / Media** → that view for this group. **Add members** → member picker. **Edit group** → edit. **Leave group** → confirmation. Member row → their profile (not drawn yet). |
| Editing a group | `304-editing-a-group` | `304-editing-a-group` | Admins edit name, photo, description, and make or remove admins or members. | **Remove admin / Make admin** per person; red close removes a member. **Save** → group info. **Cancel** → group info. |
| Read-only after you were removed | `305-read-only-after-you-were-removed` | `305-read-only-after-you-were-removed` | You were removed: history stays readable, the composer is replaced by a notice. | **Archive** → chat list. **Delete chat** → confirmation like message delete. No composer. |
| Message menu, your message | `306-message-menu-your-message` | `306-right-click-menu-your-message` | Menu on your own message: reactions, reply, thread, forward, copy, pin, edit (1 hour), delete. | Reaction → adds it. **Reply** → reply quote. **Reply in thread** → thread. **Forward** → forward picker. **Copy**. **Pin**. **Edit** → in place (within 1 hour). **Delete** → delete confirmation. |
| Message menu, their message | `307-message-menu-their-message` | `307-right-click-menu-their-message` | Menu on someone else's message: reactions, reply, thread, forward, copy, translate, pin. | Same as your message without Edit and Delete; adds **Translate**. |
| Editing in place | `308-editing-in-place` | `309-editing-in-place` | Edit a message in place; Enter saves, Esc cancels, time left is shown. | **Save** or Enter → message gets an "edited" label. **Cancel** or Esc → unchanged. |
| Delete confirmation | `309-delete-confirmation` | `310-delete-confirmation` | Delete always asks first; the message is removed for everyone. | **Delete message** → message disappears from the chat ("Message deleted" stays only inside quotes and threads). **Keep message** → closes. |
| Typing indicator | `310-typing-indicator` | `311-typing-indicator` | Other person is typing: header status and a bubble with three dots. | No buttons. The header shows "typing…" in the accent color. |
| Group chat, ticks and typing | `311-group-chat-ticks-and-typing` | `312-group-chat-ticks-and-typing` | Group chat with sender names, ticks and a typing row. | Header → group info. Ticks: one sent, two delivered, filled when everyone has read (assumption). |
| Settings | `312-settings` | none | Phone settings list: profile, language, do not disturb, appearance, log out. | Phone only. Each row opens its settings screen. **Log out** → confirmation. |
| Settings, profile | `313-settings-profile` | `313-settings-profile` | Edit photo, name, bio and status line; GitHub connection. | **Change photo** → photo picker (not drawn yet). **Save** → back. **Disconnect** (GitHub) → confirmation (not drawn yet). |
| Settings, language | `314-settings-language` | `314-settings-language` | App language (searchable, about 100) and translate messages I receive. | Language row → sets the app language. Switch → translate messages I receive. |
| Settings, do not disturb | `315-settings-do-not-disturb` | `315-settings-do-not-disturb` | Do not disturb: switch, from and until times, let mentions through. | Switch and times. "Let mentions through" lets @mentions ring. |
| Log out confirmation | `316-log-out-confirmation` | `317-log-out-confirmation` | Log out confirmation; secret chats on this device are deleted. | **Log out** → sign-in screen (Stage 2 `02-sign-in`). **Stay signed in** → closes. |
| Hover toolbar | none | `308-hover-toolbar` | Desktop hover toolbar on a message: reactions, reply, forward, edit, more. | Desktop only. Hover toolbar: reactions, reply, forward, edit (own messages), more → the full menu. |
| Settings, appearance | none | `316-settings-appearance` | Pick Graphite, Midnight or Ember. Colors only. | Desktop: its own section. On phone the swatches sit in the main Settings list. Choosing a swatch changes `data-theme` right away. |

## Stage 4: Rest of the base

| Title | Phone file | Desktop file | Purpose | Buttons and where they lead |
|---|---|---|---|---|
| Search in a chat | `401-search-in-a-chat` | `401-search-in-this-chat` | Search inside one chat, with highlighted matches. | Typing filters; a result row → jumps to that message. |
| New folder | `402-new-folder` | `402-new-folder` | Create a folder and choose its chats. | **Create folder** → adds it to the list filters. **Cancel**. |
| Archived chats | `403-archived-chats` | `403-archived-chats` | Archived chats list; a new message brings a chat back. | Row → opens the chat. Back → chat list. |
| @mention suggestions | `404-mention-suggestions` | `404-mention-suggestions` | @mention suggestions above the composer while typing. | ↑ ↓ and Enter, or tap, insert the name. |
| Notification permission prompt | `405-notification-permission-prompt` | `405-notification-permission` | Ask for notification permission after the first message is sent. | **Turn on** → browser permission prompt. **Not now** → closes. |
| Attach menu | `406-attach-menu` | `406-attach-menu` | Attach menu from the plus button: photo or video, file, code snippet. | **Photo or video** and **File** → system picker, then upload progress. **Code snippet** → code block in the composer. |
| Upload progress | `407-upload-progress` | `407-upload-progress` | A file is uploading: progress and a Cancel button. | **×** cancels the upload. On success the bubble shows the file. |
| File too large | `408-file-too-large` | `408-file-too-large` | The file is over the size limit (25 MB, placeholder); say why and offer another file. | **Choose another file** → system picker. The notice stays until dismissed. |
| Media viewer | `409-media-viewer` | `409-media-viewer` | Full-screen media viewer with download, forward, previous, next and thumbnails. | **Download**, **Forward** → forward picker, **×** or Esc → closes. Previous and next arrows; desktop arrows show on hover, arrow keys browse. |
| Reply quotes | `410-reply-quotes` | `410-replying-quote-above-composer` | Replying: the quoted message sits above the composer. | **×** cancels the reply. Sending posts the message with the quote. |
| Bob replied in a thread | `411-bob-replied-in-a-thread` | `411-bob-replied-in-a-thread` | Notice in the chat that someone replied in a thread, with View thread. | **View thread** → thread view. |
| Thread view | `412-thread-view` | `412-thread-in-right-panel` | Thread view: original message and replies, with its own composer. | Own composer. Phone: bottom sheet. Desktop: right panel; **×** closes. |
| Forward picker | `413-forward-picker` | `413-forward-picker` | Forward picker: up to 5 chats, with a preview of the message. | Pick up to 5 chats. **Forward** → sends to each chosen chat. **Cancel**. |

## Stage 5: Identity

| Title | Phone file | Desktop file | Purpose | Buttons and where they lead |
|---|---|---|---|---|
| Code blocks in messages | `501-code-blocks-in-messages` | `501-code-blocks-in-messages` | Code block in a message with language label and Copy. | **Copy** → copies the code. |
| Text formatting menu | `502-text-formatting-menu` | `502-text-formatting-toolbar` | Text formatting toolbar over selected text in the composer. | Selected text gets Bold, Italic, Strikethrough, Inline code, Code block or Link. |
| New repo room | `503-new-repo-room` | `503-new-repo-room` | New repo room: paste a public repo link, preview it, name the room. | **Create room** → `r-invite`. Bad link → `r-notfound`. **Cancel**. |
| Room created, invite link | `504-room-created-invite-link` | `504-room-created-invite-link` | Room created: invite link, expiry (7 days, placeholder), Replace link. | **Copy link** or **Share…**. **Replace link** makes a new link and expires the old one. **Done** → the room. |
| Room, Overview | `505-room-overview` | `505-room-overview` | Repo room Overview: current PR card, passing and waiting PRs, recent events. | PR card → the pull request on GitHub (external). Tabs switch views. Phone shows Chat, Overview and the last-used third tab. |
| Room, Files | `506-room-files` | `506-room-files` | Repo room Files: folders and files with last commit message and age. | Folder row → opens it (not drawn yet). File row → opens on GitHub (external). |
| Room, Pull requests | `507-room-pull-requests` | `507-room-pull-requests` | Repo room Pull requests: open, merged, closed, with status. | Chips filter Open, Merged, Closed. Row → pull request on GitHub. |
| Room, Issues | `508-room-issues` | `508-room-issues` | Repo room Issues: open, closed, mine, with labels. | Chips filter Open, Closed, Mine. Row → issue on GitHub. |
| Room, Activity | `509-room-activity` | `509-room-activity` | Repo room Activity: CI, reviews, merges and pushes by day. | No buttons; rows link to the commit, PR or CI run on GitHub. |
| Ask to join | `510-ask-to-join` | `511-ask-to-join` | Invitation for a non-member: repo summary and Ask to join. | **Ask to join** → `r-ask-sent`. |
| Ask to join, request sent | `511-ask-to-join-request-sent` | `512-ask-to-join-request-sent` | Request sent: button disabled, Cancel request offered. | **Cancel request** → back to the invitation. |
| Admin approval list | `512-admin-approval-list` | `513-admin-approval-list` | Admins approve or decline join requests. | **Approve** → person joins the room. **Decline** → removed from the list. Admins only. |
| Repo not found or private | `513-repo-not-found-or-private` | `514-repo-not-found-or-private` | Repo not found or private: say why and offer to edit the link. | **Edit the link** → `r-new`. **Back to rooms** → rooms list. |
| GitHub busy, saved data | `514-github-busy-saved-data` | `515-github-busy-saved-data` | GitHub is rate limited: saved data and when it was updated. | **Try again** → refetches; the banner disappears when GitHub answers. |
| Room details panel | none | `510-room-details-panel` | Desktop only: room details panel with media, members, notes and join requests. | Desktop only. **Mute**, **Your notes**, media grid → media viewer, **Join requests** → `r-approve`. |

## Stage 6: Extras

| Title | Phone file | Desktop file | Purpose | Buttons and where they lead |
|---|---|---|---|---|
| Notes, mine | `601-notes-mine` | `601-notes-list-and-editor` | Notes list (mine) with linked chat or room; desktop shows the editor beside it. | Row → note editor. **New note** → empty editor. Linked chip → the chat or room. |
| Note editor | `602-note-editor` | `602-note-editor-with-format-bar` | Note editor: title, text, code block, checklist, format bar. | Autosaves ("Saved just now"). Format bar for bold, italic, strikethrough, checklist, code block, link. |
| Notes, shared with you | `603-notes-shared-with-you` | `603-notes-shared-with-you` | Notes shared with me: read-only copies. | Row → read-only note. Shared notes are copies and never change. |
| A shared note, read only | `604-a-shared-note-read-only` | `604-a-shared-note-read-only` | A shared note: read only, Copy text or Save to my notes. | **Copy text**. **Save to my notes** → adds a copy to Mine. |
| Search, results | `605-search-results` | `605-advanced-search-results` | Search results grouped by type, with filters (desktop: filter column). | Type to search; tabs and filters narrow it. Result row → opens the chat at that message. |
| Search, filters | `606-search-filters` | none | Phone filters sheet: from, in, type, date, has GitHub link. | Phone only. **Show N results** applies; **Reset** clears. |
| Translating a message | `607-translating-a-message` | `608-translating-a-message` | A received message is being translated. | No buttons. Spinner with "Translating to English…". |
| Translated, with Show original | `608-translated-with-show-original` | `609-translated-with-show-original` | Translated message with Show original; original with Show translation. | **Show original** and **Show translation** toggle the message text. |
| Translation failed | `609-translation-failed` | `610-translation-failed` | Translation failed: the original is shown with Try again. | **Try again** → translates again. **Keep original** → hides the error. |
| Ctrl K quick search | none | `606-ctrl-k-quick-search` | Desktop Ctrl K quick search with results for chats, rooms and notes. | ↑ ↓ move, Enter opens, Esc closes. **Ctrl Shift F** → advanced search. |
| Ctrl K, nothing typed | none | `607-ctrl-k-nothing-typed` | Ctrl K before typing: recent items. | Shows recent chats, rooms and notes. Secret chats are not listed (open question). |

## Stage 7: Finish

| Title | Phone file | Desktop file | Purpose | Buttons and where they lead |
|---|---|---|---|---|
| Secret chat, waiting for them to accept | `701-secret-chat-waiting-for-them-to-accept` | `701-secret-chat-waiting-for-them-to-accept` | Secret chat requested, waiting for the other person. | **Cancel request** → closes. The composer stays disabled. |
| Secret chat, accept the invite | `702-secret-chat-accept-the-invite` | `702-secret-chat-accept-the-invite` | Someone asks you for a secret chat: what it means, Accept or Decline. | **Accept on this phone/computer** → secret chat opens. **Decline** → request cleared. |
| Secret chat | `703-secret-chat` | `703-secret-chat` | Secret chat: pink frame, lock and Secret label, text only, no translation. | Text only. No attach button, no translation, no link cards. Pink frame is always shown. |
| This chat is on another device | `704-this-chat-is-on-another-device` | `704-this-chat-is-on-another-device` | Secret chat opened on a device that does not hold it. | **Back to chats**. **Start a new secret chat** → new invite on this device. |
