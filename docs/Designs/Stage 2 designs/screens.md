# Screens: Stage 2

Every state exists for phone (`phone/`, 390 × 844) and desktop (`desktop/`, 1440 × 900) under the same file name. Screenshots have the same name under `screenshots/`. "Not drawn yet" means the target screen is not part of this handoff.

## Language and sign-in

| File | Purpose | Buttons and where they lead |
|---|---|---|
| `01-language` | First step of the intro. Pick the app language; the device language is selected. Choose whether received messages are translated | Language row: selects it. Translate messages I receive: switch. **Continue** → `02-sign-in` |
| `02-sign-in` | Sign in or try the demo | **Continue with GitHub** → `03-sign-in-waiting`, then `06-profile-github` on success or `04-sign-in-failed`. **Continue with Google** → Google window, then `07-profile-google`. **Try as Alice / Try as Bob** → chat list with the demo banner (not drawn yet). Terms, Privacy → external pages |
| `03-sign-in-waiting` | GitHub window is open; the other options are disabled | **Cancel** → `02-sign-in` |
| `04-sign-in-failed` | The GitHub window closed before access was allowed | **Try GitHub again** → `03`. Other buttons as in `02` |
| `05-session-expired` | Returning user, signed out after 30 days | **Continue as makarand-g** → `03`, then `13-chat-list`. **Use another account** → `02` |

## Profile setup and Google path

| File | Purpose | Buttons and where they lead |
|---|---|---|
| `06-profile-github` | First step after sign-in. Name and photo come from GitHub; GitHub shows as connected | **Change photo** → photo picker (not drawn yet). Bio and Status are optional. **Continue** → `09-get-started` |
| `07-profile-google` | Name comes from Google | **Connect** → GitHub window, then back here with GitHub connected. **Continue** → `09-get-started` (GitHub can be skipped) |
| `08-repo-rooms-no-github` | Google user without GitHub opens Repo rooms | **Open an invite link** → paste link (not drawn yet). **Connect GitHub** → GitHub window. Tab bar or rail → other tabs |

## Get started and Find someone

| File | Purpose | Buttons and where they lead |
|---|---|---|
| `09-get-started` | Three options after setup; the first is suggested | **Message someone** → `10-find-someone`. **Open an invite link** → paste link (not drawn yet). **Start a repo room** → New repo room (not drawn yet). **Skip for now** → `12-chat-list-empty` |
| `10-find-someone` | New chat: a sheet on phone, a dialog on desktop. Results here and on GitHub | **Message** (or Enter on desktop) → `15-chat-empty`. **Invite** → share an invite link. **Secret chat** switch → the chat starts as secret (not drawn yet). Close or Esc → back |
| `11-find-someone-no-results` | Nobody matches | **Copy invite link** → copies, then a toast (not drawn yet). **Share…** (phone) → system share sheet |

## Chat list

| File | Purpose | Buttons and where they lead |
|---|---|---|
| `12-chat-list-empty` | New user, no chats yet | **Find someone** → `10`. **Open an invite link** → paste link (not drawn yet). **New** → New menu. Avatar → Settings (not drawn yet) |
| `13-chat-list` | Chats with folders, unread counts, a secret chat and Archived | Row → that chat (Priya → `16-chat`). **New** → `14`. Folder chips filter the list. **Archived** → archived chats (not drawn yet). Desktop: **Search or jump to** or Ctrl K → quick search (not drawn yet) |
| `14-chat-list-new-menu` | New: a sheet on phone, a menu under the button on desktop (keys N, G, R) | **New chat** → `10`. **New group** → not drawn yet. **New repo room** → not drawn yet; Google users without GitHub get `08`. Close or Esc → `13` |

## 1-1 chat

| File | Purpose | Buttons and where they lead |
|---|---|---|
| `15-chat-empty` | First time opening a chat with someone | **Say hi** → puts "Hi" in the composer. Back (phone) → `13` |
| `16-chat` | Messages, a translated message, a GitHub link card, read ticks | **Show original** → shows the Hindi text. Link card → repo panel (not drawn yet). **Send** (Enter) → `17-chat-sending`. Notes icon (phone) and details icon (desktop) → your notes or the details panel (not drawn yet) |
| `17-chat-sending` | Last message on its way | Becomes a sent message (as in `16`) or `18-chat-failed` |
| `18-chat-failed` | Last message did not send | **Retry** → `17`. **Delete** → removes the message |

## Connection

| File | Purpose | Buttons and where they lead |
|---|---|---|
| `19-reconnecting` | Connection dropped; the app keeps working | The banner disappears by itself on reconnect |
| `20-server-offline` | Our server is down; the person's internet works | **Try now** → retries at once. Retries every 12 seconds by itself. **Service status** → external status page |

## Arabic, mirrored

| File | Purpose |
|---|---|
| `phone/21-chat-list-arabic`, `phone/22-chat-arabic`, `desktop/21-arabic` | The chat list and a chat in Arabic, mirrored right to left. Buttons lead where their English versions do (`13`, `16`). Repo names, branches and the link card stay left to right |
