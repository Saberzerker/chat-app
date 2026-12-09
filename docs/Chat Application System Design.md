

# Overview:
Create a chat application.  No restrictions on libraries, protocols, hosted services and code agents , (but if a code agent is used, need to share the chat history). The app will be tested equally on UX, code quality, system architecture, extra features, everything. The submission should be in the form of a GitHub repo, and should have some level of documentation.

**App identity:** A chat app for developers, built around GitHub (dark theme, code font, `Ctrl+K` shortcuts).

# Base Functional feature 
*(which need to be made in my opinion.)*

1) 1-1 Chatting
2) Group Chatting
3) Read Reciepts
4) Media Shares ( audio, video, files, images)
5) Push Notifications
6) Registrations and Authentication
7) Message history
8) Presence Indicators
9) Multi Device Synchronization
10) Typing indicators
11) Message Replies and Forwards
12) Search
13) Chat Folders
14) Archive Chats
15) @Mentions


# Base Non Functional Features:

1) Scalability ( basic ):
	1) 
2) Reliability
3) Security
4) Low latency


# Advanced Functional Features:
1) Translations (app language, received message language, one-off translate)
2) Internal notes per chat and a notes view in the UX
3) Advanced Search
4) Monitoring Services (Grafana)
5) Secret Chats (end-to-end encrypted, 1-1 only)
6) Repo rooms and in-app repo viewer (public GitHub repos)
7) Code snippet sharing and text formatting


# Considerations: 

1) Programming Language:
	1) Front End - JavaScript
	2) Backend - Java (Spring Boot)

2) Database & Backend:
	1) Primary: Supabase (PostgreSQL + Realtime + Auth + Storage)
	2) Hot Storage: Redis (last 50 messages of active chats)
	3) Warm Storage: Supabase Postgres (indexed for pagination)
	4) Cold Storage: Supabase Storage (media + messages older than 90 days)
	5) Why Supabase: Auth built-in, Postgres as chosen, Realtime WebSocket channels, free tier

3) Delivery Semantics: at least once delivery + decoupling of messages

4) Protocol Choice: Websockets (via Supabase Realtime)

5) Message Queues: Kafka (background jobs only)

6) 


# Considerations not though about: 
1) **Indexing strategy** determines how quickly users can load conversation history and search across messages. Primary indexes on user ID and conversation ID enable fast retrieval of recent messages using the clustering key for ordered access. Secondary indexes on timestamps support scrolling through history with cursor-based pagination.

	Full-text search indexes using Elasticsearch or similar technologies allow users to find specific messages across their entire chat history, though this requires asynchronous indexing pipelines that add operational complexity. Each index adds storage overhead and write latency, so you must balance query capabilities against operational costs based on actual usage patterns.



# Things to watch out for: 

1) Candidates often underestimate message ordering complexity. In distributed systems, “happened before” relationships are not always obvious, and naive timestamp-based ordering fails under clock skew between servers.
2) Message ordering across partitions is not guaranteed in Kafka. You must route all messages for a given conversation to the same partition using consistent hashing on the conversation ID, or implement application-level ordering using sequence numbers.
3) Supabase Realtime edge cases under extreme load: Realtime subscriptions may experience delays or message loss under very high throughput (1000+ msg/sec per conversation). Ordering comes from sequence numbers in Postgres, and clients fetch anything they missed. Monitor Realtime latency and have fallback polling ready.





# Details

## A) Base Functional Requirements:

### 1) 1-1 Chatting

**Overview:** Direct messaging between two users with real-time delivery, persistent history, and message status tracking.

**Message Flow:**
1. **Sender** sends message to Spring Boot
2. **Spring Boot** checks login and membership, then assigns the next sequence number
3. **Database** saves message to Supabase Postgres, then Redis is updated
4. **Supabase Realtime** broadcasts to each member's private channel
   - **If Online:** Realtime push via WebSocket (~30ms) → Recipient receives instantly
   - **If Offline:** Recipient fetches everything after their `delivered_seq` on reconnect
5. **Kafka** gets a "message created" event → Push notification if the recipient is offline
6. **Status tracking:** Sent → Delivered → Read

**Data Model:** see [[#E) Data Model]]

**Storage Strategy:** see [[#2) Database & Backend]]

**Key Features:**
- Supabase Realtime for instant delivery (WebSocket push, not polling)
- Cursor-based pagination for history scrolling
- Postgres sequence numbers provide canonical ordering within conversations
- Message status tracking (sent → delivered → read)
- Offline messages are fetched from Postgres on reconnect

**Edge Cases:**
- Clock skew between servers: Use sequence numbers, not timestamps
- Duplicate messages: Idempotent keys on message creation (`client_id`)
- Out-of-order delivery: Clients sort by sequence number

### 2) Group Chatting

**Overview:** Messaging between multiple users (N participants) with real-time delivery, group member management, consistent message ordering, and configurable history access.

**Key Differences from 1-1 Chatting:**
- Messages broadcast to N recipients, not just one
- Dynamic membership (join/leave/remove operations)
- Sequence numbers establish canonical ordering across all members
- Hybrid delivery strategy based on group size

**Message Flow:**
1. **Sender** sends message to group via Spring Boot
2. **Backend** receives and assigns monotonically increasing sequence number per group
3. **Message persisted** to Postgres with sequence number + conversation_id
4. **Fan-out decision:** 
   - **Small groups (< 100):** Broadcast immediately to all members (fan-out-on-write)
   - **Large groups (> 100):** Members fetch on sync (fan-out-on-read)
5. **Delivery:** Online members receive via Supabase Realtime, offline members fetch from Postgres on reconnect

**Data Model:** see [[#E) Data Model]]

**Hybrid Fan-out Approach:**
Combines both fan-out-on-write and fan-out-on-read based on group size and member activity.
- **Small groups:** Use fan-out-on-write for instant delivery to all members
- **Large groups:** Use fan-out-on-read for efficiency (members fetch messages on sync)
- **Mixed delivery:** Online members receive WebSocket push, offline members fetch on reconnect

**Message Ordering in Group Chats:**
Server assigns monotonically increasing sequence numbers within each group to establish canonical ordering. Clients display messages sorted by sequence number rather than arrival time. This ensures all participants see the same conversation flow even under network delays and concurrent messages.

**Edge Cases:**
Under network partitions, concurrent messages from different senders might receive sequence numbers in an order that doesn't match wall-clock time, but consistent sequence ordering ensures all participants see identical conversation flow.

**Membership Management:**
- Users who leave stop receiving new messages immediately while retaining access to messages sent before departure (policy-dependent)
- New members receive full history or only messages after joining (configurable)
- Coordination between membership service, message routing, and client caches prevents leaked messages or missing content
- Administrator-controlled join/leave/remove operations with real-time updates


### 3) Read Receipts

**Overview:** Track which messages users have read using cursor-based approach (not per-message tracking). Show read status (Sent → Delivered → Read) with blue ticks. Multi-device sync via persistent cursors.

**Data Model (Cursor-based):** two counters per user per chat in `conversation_members`, which only go up (see [[#E) Data Model]])
- `delivered_seq`: last message that reached the user's device
- `read_seq`: last message the user read
  - Example: User A read up to message #142 in chat #5

**Message Flow:**
1. **User scrolls** to message #142 → Debounce timer starts (500ms)
2. **More scrolls** within 500ms → Reset timer
3. **Timer fires** (user stopped scrolling) → Send batch read receipt
4. **Backend receives** `{chat_id, user_id, read_up_to: 142}`
5. **Update cursor** in Postgres: `read_seq = 142` for User A in chat #5
6. **Supabase Realtime broadcasts** to all devices of User A (device sync)
7. **Sender sees** blue ticks once all recipients' cursors pass that message
8. **UI shows:** 
   - ✓ grey = **Sent** (saved on the server)
   - ✓✓ grey = **Delivered** (reached the recipient's device; in groups, every member's)
   - ✓✓ blue = **Read** (read by the recipient; in groups, by every member)

**Implementation Details:**
- **Debounce on client:** 500ms wait after scroll stops
- **Batch size:** Send 1 cursor update (covers all messages since last read)
- **Persistence:** Cursors stored in Postgres, persists across sessions/devices
- **Multi-device:** When User A logs in on Device B, fetch cursor, show unread count
- **Group chats:** Aggregate read status (show when all members have read)

**Optimization:**
- **No storage for individual reads:** Only cursor tracked, not every message
- **Minimal DB writes:** 1 update per batch vs 100s of updates

**Edge Cases & Solutions:**

**1. Offline Read Receipts:**
- Read receipt kept on the device
- Sent when user reconnects
- Cursor updated on reconnect

**2. Message Deletion (Erase + Placeholder):**
- **Erase immediately** - Clear the text, translations and files, and set `deleted_at = timestamp`
- **Keep the empty row** - So threads and replies don't break
- **Keep sequence number intact** - Sequence numbers never change, only visibility
- **UI filters deleted messages** - Don't render messages where `deleted_at IS NOT NULL`
- **Cursor validation unaffected** - Points to sequence number, not message ID
- **Example:**
  - Messages: 1, 2, (3 deleted), 4, 5
  - User cursor: 5
  - UI shows: 1, 2, 4, 5 (skips 3)
  - Unread count: 0 ✓
  - Cursor still valid: 5 ✓

**3. Multi-device Sync:**
- Cursor fetched on login to each device
- Max cursor wins: `cursor = max(device_A_cursor, device_B_cursor)`
- Supabase Realtime broadcasts cursor updates across devices
- No concurrent write conflicts: ignore write if `incoming_cursor < stored_cursor`

**4. User Leaves Group:**
- Keep read cursor (shows conversation history)
- Stop sending new read receipts (not a member anymore)
- Keep the `conversation_members` row and set `left_at_seq`

**5. Catch-up on Reconnect:**
- Fetch stored cursor from Postgres
- Calculate unread: `unread_count = latest_message_seq - read_cursor`
- Display unread badge, fetch messages after cursor

**6. Large Gaps in History:**
- If cursor = 5000, all messages ≤ 5000 are implicitly read
- No gap: `if (msg_seq ≤ cursor) → read else → unread`

### 4) Media Shares (audio, video, files, images)

**Overview:** Share media files (images, videos, audio, documents) with compression, thumbnail previews, and lazy-loading. Similar to WhatsApp/Discord approach.

**File Size Limits:**
- **Max per file:** 50MB (only images are compressed)
- **Supported types:**
  - Images: JPEG, PNG, WebP
  - Videos: MP4, WebM
  - Audio: MP3, WAV, M4A
  - Documents: PDF, DOC, DOCX, TXT

**Upload & Compression Flow:**

1. **Client-side:**
   - Validate file size (< 50MB)
   - Compress image (JPEG, 80% quality)
   - Generate thumbnail (200x200px, ~20KB)
   - Upload both thumbnail and media straight to Supabase Storage

2. **Server-side (Backend):**
   - Give the client a temporary upload link
   - Generate metadata (dimensions, duration, file type)
   - Store in DB: one `attachments` row per file

3. **Storage Strategy:** all media and thumbnails stay in Supabase Storage

**Different Handling by Type:**

**Images:**
- Compression: 60-80% (JPEG, 80% quality)
- Thumbnail: 200x200px
- Display: Show thumbnail in chat, open full image in modal on click
- Storage: Compressed full + thumbnail

**Videos:**
- No compression or re-encoding (store as-is)
- Thumbnail: Extract frame at 2 seconds, generate 200x200px
- Display: Show thumbnail + play icon, download/stream on click
- Storage: Store once

**Audio:**
- No compression (store as-is)
- Display: Show audio icon + duration + play button
- Download: On-demand streaming
- Storage: Store once

**Documents (PDF/DOC):**
- No compression (store as-is)
- Thumbnail: Generic document icon or first-page preview (if PDF)
- Display: Show file name + size, download on click
- Storage: Store once

**Message Flow:**

1. **User selects media** → Client compresses images + generates thumbnail
2. **Upload thumbnail + media** → Supabase Storage
3. **Backend stores DB record** → `attachments`
4. **Chat displays thumbnail** → Lazy-load, show immediately
5. **User clicks thumbnail** → Download full media on demand, display in modal

**Data Model:** see [[#E) Data Model]]

**Edge Cases:**

- **Large videos:** Reject above the size limit with a clear message
- **Offline upload:** Keep media on the device, retry on reconnect
- **Network interruption:** Resume upload from last chunk (if supported)
- **Deleted media:** File is deleted immediately, unless a forwarded copy still uses it
- **Shared media:** Same file uploaded multiple times → deduplicate by content hash, store once, reference multiple

**Performance Optimizations:**

- **CDN delivery:** Serve media via Supabase Storage CDN (Cloudflare)
- **Lazy-load:** Only load thumbnails visible on screen
- **Compression ratios:** Images ~60% reduction

### 5) Push Notifications

**Overview:** Send push notifications to offline users when they receive messages (1-1 and group chats). Uses Firebase Cloud Messaging (FCM) for cross-platform delivery.

**When to Send:**
- User is offline (not connected via WebSocket)
- New message arrives in conversation
- Applies to 1-1 and group chats
- Not sent if user is active in chat (don't interrupt)

**Push Notification Content:**

```
Title: Sender Name
Body: "sent a message"
Data:
  - conversation_id
  - message_id
  - chat_type (1-1 or group)
```

**Flow:**

1. **User A sends message** to User B
2. **Backend routes:** Is User B online?
   - **If online:** Supabase Realtime delivers message instantly
   - **If offline:** Message waits in Postgres until User B reconnects
3. **User B offline** → Kafka event triggers FCM push notification
4. **Device receives push** → Show notification with "Sender Name: sent a message"
5. **User clicks notification** → Open app → Open conversation
6. **Message shows as delivered** → Later marked as read when user views

**Implementation (Firebase Cloud Messaging):**

```
1. Client stores FCM token on login
   - Request permission for notifications
   - Get FCM token from device
   - Send token to backend, store in DB

2. Backend sends notification
   - Kafka consumer detects offline user
   - Query user's FCM token from DB
   - Call FCM HTTP v1 API using the Firebase Admin SDK for Java
   - Keep this in one Java class, so the provider can be swapped
   - Payload: title, body, data (conversation_id, message_id)

3. FCM handles delivery
   - Routes to user's device(s)
   - Retries if device offline
   - Drops after expiry
```

**Data Model:** see [[#E) Data Model]]

**Aggregation Strategy:**

- **Multiple messages from same sender** → Send single notification with count
  - Example: "Alice sent 3 messages" (instead of 3 separate notifications)
  - Reduces notification spam
  - Queue messages, send one notification per 5 minutes if still offline

**Notification Actions:**

- **Now:** Tap notification → Open conversation
- **Later:** Reply directly from notification (requires OS-level support)

**Edge Cases:**

- **User logs out:** FCM token becomes invalid, next notification fails (handle gracefully)
- **User disables notifications:** Store preference in DB, skip sending
- **Network offline:** FCM retries for 24 hours
- **Multi-device:** Send to all devices with valid tokens
- **iPhone:** Web push only works once the app is added to the home screen
- **User back online mid-notification:** Message already delivered via Realtime, notification still shows (acceptable)

**Monitoring:**

- Track notification delivery rate (sent vs delivered)
- Monitor FCM failures (invalid tokens, quota exceeded)
- Alert if notification latency > 5 seconds

### 6) Registrations and Authentication

**Overview:** GitHub and Google login, plus one-click demo users for testing. No passwords. JWT tokens for session management. Phone OTP isn't built; mention it in the README as a future option (needs a paid SMS provider).

**Registration & Login Methods:**

**Option 1: GitHub or Google Login**
- User clicks "Sign in with GitHub" or "Sign in with Google"
- With GitHub, their username and avatar become their profile. Ask for basic access only, never the `repo` scope
- Redirected to provider's OAuth flow
- Supabase handles authentication
- Returns JWT token (access + refresh)
- Result: Instant signup, no password needed

**Option 2: Demo Users**
- User clicks "Try as Alice" or "Try as Bob" and is signed in to a ready-made test account
- Both accounts come with simple sample data (a 1-1 chat, a group and a repo room). Makarand's account is in the sample group
- Result: Anyone can test a two-person chat without two Google accounts

**First Screen (GitHub or Google users):** New accounts start empty, so they get three options:
- **Find someone to chat with:** search by name or username. Makarand's account is always suggested first
- **Create a group**
- **Create a repo room:** pick from their public GitHub repos (Google users paste a repo link instead)

**Skip:** MagicLink (email-based) - reduces channel complexity

**Authentication Flow:**

```
1. User opens app
2. Not authenticated → Show login screen
3. User chooses:
   a) "Sign in with GitHub" / "Sign in with Google" → Spring starts the login with Supabase → provider page → back to Spring
   b) "Try as Alice" / "Try as Bob" → Spring logs in the demo account
4. Spring keeps the refresh token in a secure cookie, and gives the page a short access token
5. All API calls include the access token in the Authorization header
6. Access token expires after 1 hour → the page asks Spring for a new one, which uses the cookie
```

**Where the Login Is Kept (like Slack, following OWASP):**

Nothing is saved in localStorage: it can be read by any code on the page, which is how Discord tokens get stolen.

| What | Kept where | If code on the page is malicious |
|------|------------|----------------------------------|
| **Refresh token** (stays logged in for weeks) | `HttpOnly`, `Secure`, `SameSite=Strict` cookie, set by Spring | Can't be read |
| **Access token** (1 hour) | Page memory only, never saved | Usable for an hour at most |

- **One address:** Vercel forwards `/api/*` to the laptop's Tailscale address (rewrites in `vercel.json`), so the website and the API share one address. That makes the cookie work, removes the need for cross-site (CORS) settings, and hides the laptop's address
- **Login exchange:** Spring does the Supabase login exchange (PKCE), so the browser never sees the refresh token
- **Reloading the page:** the page asks Spring for a new access token, using the cookie
- **Live updates:** Supabase Realtime gets the access token from memory, and is given the new one every hour
- **Logout:** Spring ends the session in Supabase and clears the cookie

**User Profile:**

On successful authentication, Supabase creates user record with:
- `id` (UUID)
- `email` (from GitHub or Google)
- Custom fields are in `profiles` (see [[#E) Data Model]])

**Security:**

- **Passwords:** None stored (GitHub or Google handles auth)
- **Links:** Everyone gets the same app link. Links never log anyone in, and never contain usernames
- **Staying logged in:** Users log in once per browser. Links (including repo room links) open straight away if they're already logged in; otherwise they log in and then land on that page
- **JWT signing:** Supabase's asymmetric signing keys, so Spring checks tokens itself without calling Supabase
- **Keys:** Supabase's new publishable and secret keys, not the old `anon` and `service_role` (retired in early 2027)
- **Token expiry:** Access tokens short-lived (1 hour)
- **HTTPS only:** All auth requests over secure connection
- **Page safety:** Message text is never shown as raw HTML, and the website sends a Content Security Policy so only our own code runs on it

**Email Verification:**

- Social login: Provider verifies email
- No separate email verification step needed

**Password Reset (if needed later):**

- Social login: Use provider's account recovery
- Future: Add account recovery flow if needed

**Implementation (Supabase):**

```
Client Side:
1. "Sign in" sends the browser to Spring's login address
2. Keep the access token in memory and use it for all API calls
3. On a 401, ask Spring for a new access token once, then show "Session expired"

Backend Side:
1. Do the Supabase login exchange and set the refresh token cookie
2. Verify the access token on every request, using Supabase's public signing keys
3. Take user_id from the token
```

**Edge Cases:**

- **Token expiry during request:** The page gets a new access token and retries once, transparent to the user
- **Logout from one device:** Other devices stay logged in (accepted for now)

### 7) Message History

**Overview:** Load and display message history with cursor-based pagination. Show messages in chronological order with date separators. Lazy-load older messages on scroll-up.

**Initial Load:**
- Load the **last 50 messages**, however old they are (same as one scroll-up page)

**Pagination (Scroll-Up for Older Messages):**
- Load **50 messages per page** when user scrolls to top
- Uses cursor-based pagination: `loaded_up_to_sequence = X`
- Query: `SELECT * FROM messages WHERE conversation_id = ? AND seq < X ORDER BY seq DESC LIMIT 50`
- Repeat until no more messages

**Message Ordering:**
- Display by **sequence_number** (server-assigned, not timestamp)
- Guarantees same order for all users regardless of network delays
- Prevents "message order differs on different devices"

**Display Format (like WhatsApp):**

```
[Date Separator] ← "Today", "Yesterday", "Mar 15", etc.
├─ 09:30 AM
│  Sender: "Hey, how are you?"
├─ 09:35 AM
│  Sender: "Sent a photo" [thumbnail]
│
[Date Separator] ← "Mar 14"
├─ 11:45 PM
│  Sender: "Talk tomorrow?"
```

**Timestamp Display:**
- Show time (HH:MM AM/PM) next to each message
- Show date separator above first message of each day
- Recalculate dates based on user's timezone

**Soft-Delete Handling:**
- When loading history, skip messages where `deleted_at IS NOT NULL`
- UI shows no gap (previous and next messages appear adjacent)
- Deleted message was at seq #50 → seq #49 and #51 are adjacent in display

**Performance Optimization:** see [[#2) Database & Backend]] for the hot, warm and cold tiers

**Search in History:**
- **Local search:** Search from current scroll position onward (covered in Search feature)
- **Advanced search:** Full history search with filters (covered in Advanced Search feature)

**Data Model:** see [[#E) Data Model]]

**Query Optimization:**

```sql
-- Initial load: last 50 messages
SELECT * FROM messages 
WHERE conversation_id = ? 
  AND deleted_at IS NULL
ORDER BY seq DESC 
LIMIT 50;

-- Pagination: load older messages
SELECT * FROM messages 
WHERE conversation_id = ? 
  AND deleted_at IS NULL
  AND seq < ? 
ORDER BY seq DESC 
LIMIT 50;
```

**Edge Cases:**

- **Empty conversation:** Show "No messages yet"
- **All messages deleted:** Show "No messages" (like empty)
- **Large gap in sequence numbers:** Display as normal (use sequence, not timestamp)
- **User joins group mid-conversation:** Show messages since they joined (earlier messages hidden by default, can scroll to load)
- **Timezone changes:** Recalculate date separators based on user's current timezone

### 8) Presence Indicators

**Overview:** Show real-time user presence status (Online, Away, DND, Offline) using Supabase Realtime Presence. Update displayed next to usernames in conversations and contact lists.

**Presence States:**
- **Online:** User is actively using the app (recent activity)
- **Away:** User connected but idle (no activity for 5+ minutes)
- **DND (Do Not Disturb):** User manually set, suppress notifications but show as online
- **Offline:** User not connected or timeout reached

**Detection (Supabase Realtime Presence):**

1. **Client joins** its own `presence:{user_id}` channel with its status (online|away|dnd)
2. **Contacts subscribe** to that channel and see status changes live
3. **Client sets itself** to "away" after 5 minutes without activity
4. **On disconnect,** Supabase tells the subscribers → Contacts see "offline"

**Display Format:**

```
Conversation Header:
  User Name ● (green dot) [Online]
  
Contact List:
  User1 ● Online
  User2 ◐ Away (yellow dot)
  User3 ◑ DND - Custom message (orange dot)
  User4 ○ Offline (gray dot)
```

**Multi-Device Handling:**

- **User logged in on 2 devices:**
  - Device A: active → status = "online"
  - Device B: idle > 5 min → status = "away"
  - Overall status = **Online** (any device active = online for user)

- **User logs out of Device A:**
  - Device A: disconnects
  - Device B: still active
  - Overall status = **Online** (Device B still active)

- **Both devices disconnect:**
  - Overall status = **Offline**

**Data Model:** no table, status is live only (the DND setting is in `profiles`)

**Auto-Idle Detection:**

- Client tracks the time of the last activity
- If `now - last_activity > 5 minutes` → set status to "away"
- Example: User has app open but hasn't typed/scrolled in 5+ min → show as "away"
- User resumes activity → automatically back to "online"

**DND (Do Not Disturb) Mode:**

- User can toggle DND manually
- Status shows as "DND" with optional custom message (e.g., "In a meeting")
- **Notifications:** Suppressed (no push notifs)
- **Presence:** Still visible as online/away/offline (shows "DND" badge)

**Update Frequency & Trade-offs:**

| Aspect | Decision | Trade-off |
|--------|----------|-----------|
| **Idle timeout** | 5 minutes | Shows "away" if no activity |
| **Broadcast only to online contacts** | Yes | Reduces bandwidth, but new users see stale data until next change |

**Edge Cases:**

- **Network blip (1-2 seconds):** Client reconnects automatically
- **Phone sleep mode:** Connection drops → offline
- **User loses connection mid-activity:** Status = offline after a short delay (acceptable lag)
- **Multi-device offline sync:** Mark all devices offline when user logs out

### 9) Typing Indicators

**Overview:** Show real-time "User is typing..." indicator with animated dots using Supabase Realtime Broadcast. Throttled client-side to reduce server load.

**Display Format:**

```
Conversation:
  [Previous messages...]
  
  Alice is typing... ●●●
  
  [Message input box]
```

**Architecture (Supabase Realtime Broadcast):**

**Problem with naive approach (polling):**
- Polling every 500ms = high latency + massive server load
- Bandwidth waste even when no typing
- Not true real-time

**Solution: Publish-Subscribe Model**

1. **Client (Alice) types a message**
   - Throttle: send on the first keystroke, then at most once every 2 seconds while typing
   - Broadcast on the chat's private channel: `{user_id, conversation_id, is_typing: true}`

2. **Supabase Realtime** sends it to everyone who has that chat open (nothing is stored)

3. **Clients in conversation receive typing event**
   - Display: "Alice is typing..." with animated dots
   - Auto-clear: if no new typing event for 3 seconds → hide indicator

4. **User stops typing**
   - After 3+ seconds of no keystroke → send `is_typing: false`
   - Remove typing indicator from all clients

**Data Model:** no table, typing is live only

**Timing & Thresholds:**

| Setting | Value | Reason |
|---------|-------|--------|
| **Client throttle** | 2 seconds | Shows instantly, and repeats before the 3s auto-clear |
| **Auto-clear timeout** | 3 seconds | If no typing event for 3s, hide indicator |
| **Max indicators shown** | 3 (Alice, Bob, Carol) | UI clutter if too many |

**Edge Cases:**

- **User switches away from input field:** Send `is_typing: false` immediately
- **Network disconnect:** Typing indicator clears after 3s timeout (server doesn't know user is gone)
- **User rapidly types then stops:** Throttle prevents spam, 3s timeout catches the "stopped" state
- **Multi-device same user:** Only show one "typing..." (merge by user_id)
- **Multi-conversation:** Typing in conversation A doesn't affect conversation B

**Performance Optimization:**

- **Throttling:** At most one typing event every 2 seconds
- **Max 3 indicators:** UI only shows first 3 typing users (avoid clutter)

**What NOT to do (avoid these):**

❌ Polling server every 500ms (high latency + load)  
❌ Local-only delivery (doesn't work with multi-server)  
❌ Send on every keystroke (massive bandwidth waste)  
❌ No timeout (stuck "typing..." if crash)  

### 10) Message Replies and Threads

#### Design Pattern

**Level 0 (Standalone):** Original message, no parent  
**Level 1 (Reply):** Direct reply to a message → shows quote bubble, inline display  
**Level 2+ (Thread):** Reply to a reply → enters thread mode, collapsible tree under original

#### Data Model

See [[#E) Data Model]]. Depth isn't stored, it comes from two fields on `messages`:
- **Depth 0:** no `reply_to_id`
- **Depth 1:** `reply_to_id` is the same as `thread_root_id`
- **Depth 2+:** `reply_to_id` is different from `thread_root_id`

#### Display Rules

| Depth | Display | Behavior |
|-------|---------|----------|
| 0 | Standalone message | Normal chat flow |
| 1 | Quote bubble (truncated original above reply) | Inline, indent + color background |
| 2+ | Nested in collapsible thread | Thread group shows original → all depth-1+ replies |

**New thread replies:** Show "Bob replied in a thread" at the bottom of the chat, so replies to old messages aren't missed.

**Example flow:**
```
Message A (depth 0)
  ↓ (user replies to A)
Message B (depth 1, parent=A) — shows as reply quote
  ↓ (user replies to B)
Message C (depth 2, parent=B) — thread mode
  ↓ (user replies to C)
Message D (depth 3, parent=C) — thread mode (nested deeper)
```

**Client rendering:**
```
[Original Message A]
  [B: Reply quote to A]
    > [Thread: C, D, ... (expandable)]
```

#### Backend Logic

- **On reply:** `thread_root_id` = the parent's `thread_root_id`, or the parent itself if it has none
- **On "View thread":** Fetch the root plus every message with that `thread_root_id`, sorted by `seq`
- **Index:** `messages(thread_root_id, seq)`

#### Edge Cases

| Case | Handling |
|------|----------|
| **Parent deleted (soft)** | Show "[Message deleted]" in quote, reply still visible |
| **Parent not in same conversation** | Reject reply (validation: parent_conversation_id = current_conversation_id) |
| **Reply to soft-deleted reply** | Allow (depth chain unbroken), but quote shows "[deleted]" |
| **Deep nesting (depth 100+)** | No limit (recursive tree is valid), but client may collapse very deep threads |
| **Media in reply** | Quote shows media preview (thumbnail or "[Image]"), reply can have its own media |
| **Edited reply** | Update content + `edited_at` (within 1 hour), preserve parent chain |
| **Cursor-based pagination + threads** | Threads fetched on-demand; main feed cursor unaffected |

---

### 10b) Message Forwards

#### Design

**Forward:** Copy a message to 1–5 different conversations with attribution label.

#### Data Model

See [[#E) Data Model]] (`forwarded_from_user_id`, `forwarded_from_conversation_id`)

#### Display

**Label format:**
```
┌─ Forwarded from [Original Sender] in [Group Name]
│
│ [Original message content / media]
└─
  [Forwarder's optional comment]
```

**Visual:** Slight gray background, forwarded-icon badge.

#### Rules

| Rule | Rationale |
|------|-----------|
| **Can forward any message** | Level 0, 1, 2+ all forwardable, but only that message (not whole thread) |
| **Cannot forward soft-deleted** | Reject with error "Message no longer available" |
| **Cannot forward if user not in original group** | Only forward messages you can see |
| **Can only forward to connections** | Chats you're in, or people you already share a chat or group with |
| **Multi-destination: 1–5 chats** | Spam prevention; batch write efficiency |
| **Reactions/reads reset** | Forwarded message is new (0 reactions, 0 reads) |
| **Media:** Link original | Link original URL (don't re-upload); saves storage |
| **Show original sender** | Always label "Forwarded from X", even if forwarder is X |

#### Edge Cases

| Case | Handling |
|------|----------|
| **Forward a reply (depth 1)** | Forward just that reply message, not parent or thread |
| **Forward a thread message (depth 2+)** | Forward just that node, lose parent context |
| **Forward to 1:1 and group** | Works; same message goes to both |
| **Forward media** | Link original URL (don't re-upload) |
| **Forward then delete original** | Forwarded copy unaffected (independent message) |
| **User removed from original group** | Forwarded copies still exist in destination groups |
| **Secret chat messages** | Can't be forwarded |

---

### 11) Search


**Overview:** Search within current conversation using Postgres full-text search (FTS). Single conversation only. To search all chats with filters, see [[#3) Advanced Search]].

**MVP Scope Constraint:** Super polished MVP, not full-fledged app. Postgres FTS only, no Elasticsearch. No caching, no offline search, no cross-conversation search.

**Search Modes:**
- **Base Search (MVP):** Single conversation, Postgres FTS, hot+warm tiers (90 days), simple chronological ordering
- **Advanced Search:** Cross-conversation with filters, also in Postgres (see [[#3) Advanced Search]])

**Key Decisions (Locked via Grilling Session):**

| Decision | Choice | Rationale |
|----------|--------|-----------|
| **Indexing Backend** | Postgres FTS only | Elasticsearch deferred to post-MVP scaling |
| **Search Scope** | Single conversation only | No cross-conversation search for MVP |
| **Index Retention** | 90 days rolling | Simpler ops, manageable storage |
| **Word Matching** | Prefix ("hel" finds "hello") | Results show up while the user is still typing |
| **Result Ordering** | Chronological (newest first) | Simplest ranking, matches user expectation |
| **Pagination** | Simple offset, 1000-result cap | No keyset complexity for MVP |
| **Caching** | None (fresh query every time) | Strong consistency; add caching post-MVP if needed |
| **Soft Delete Handling** | Completely hidden from results | Deleted messages never appear in search |
| **Threading Support** | Search all depths, show parent context | Replies (depth 1+) returned with truncated parent |
| **Latency SLA** | < 500ms target (fail fast at 2s) | Postgres FTS on indexed single conversation |
| **Concurrent Searches** | 1 per user (sequential) | Prevents Postgres overload |
| **Offline Search** | No offline search (feature doesn't exist) | Deferred; acceptable for MVP |
| **Postgres Down** | Fail fast: "search unavailable" | Don't over-engineer fallback; 99.9% uptime acceptable |
| **Multi-device Consistency** | Strong (query fresh Postgres) | No eventual consistency complexity for MVP |
| **Click Behavior** | Mark message as read + advance cursor | Clicking search result marks message as read |

**Data Model:** see [[#E) Data Model]], plus a search column and indexes:

```sql
-- Full-text search vector ('simple' = no stemming, so prefixes match)
ALTER TABLE messages ADD COLUMN search_vector TSVECTOR GENERATED ALWAYS AS (
  to_tsvector('simple', coalesce(content, ''))
) STORED;

-- Indexes (critical for performance)
CREATE INDEX idx_messages_search_vector ON messages USING GIN(search_vector) 
  WHERE deleted_at IS NULL; -- Only index non-deleted
CREATE INDEX idx_messages_created_at ON messages(created_at DESC);
```

**Search Query Implementation:**

```sql
-- Base search: single conversation, Postgres FTS with prefix matching
-- $prefix_query: special characters become spaces, then each word gets ":*"
--   e.g. "bug fi" → "bug:* & fi:*"
SELECT 
  id, conversation_id, sender_id, content, seq, 
  created_at, reply_to_id, thread_root_id
FROM messages
WHERE 
  conversation_id = $conversation_id
  AND deleted_at IS NULL
  AND search_vector @@ to_tsquery('simple', $prefix_query)
ORDER BY created_at DESC
LIMIT $limit OFFSET $offset;
```

**Message Flow:**

1. **User types search query** → Debounce 300ms
2. **Submit search API call** → Backend validates (non-empty, max length)
3. **Postgres executes FTS query** → Index lookup on `search_vector` GIN index
4. **Results returned** (newest first) → Include parent message context if depth 1+
5. **User clicks result** → Scroll to message in conversation, mark as read, update `read_seq`
6. **Pagination** → Offset-based, load next 50 results

**Storage & Indexing:**

- **Last 90 days:** Postgres, indexed on `search_vector`
- **Older than 90 days:** Archived to Supabase Storage, NOT indexed (search scope = 90 days max)
- **Index Updates:** Synchronous on message creation and edit (Postgres GENERATED ALWAYS updates `search_vector`)
- **Soft Delete:** Index only searches `WHERE deleted_at IS NULL`; deleted messages excluded automatically

**API Endpoint:**

```
POST /api/v1/conversations/{chat_id}/search
Content-Type: application/json   (required)

Request:
{
  "query": "bug fix",
  "limit": 50,
  "offset": 0
}

Response (200 OK):
{
  "results": [
    {
      "id": "uuid",
      "sender_id": "uuid",
      "sender_name": "Alice",
      "content": "found the bug fix",
      "created_at": "2026-12-06T10:00:00Z",
      "depth": 0,
      "parent_message": null
    },
    {
      "id": "uuid",
      "sender_id": "uuid",
      "sender_name": "Bob",
      "content": "applied bug fix to production",
      "created_at": "2026-12-06T09:55:00Z",
      "depth": 1,
      "parent_message": {
        "id": "parent_uuid",
        "sender_name": "Alice",
        "content": "here's the bug fix [truncated]..."
      }
    }
  ],
  "total_count": 42,
  "has_more": true
}

Error Cases:
- 400: Invalid query (empty)
- 403: Not a member of this chat
- 404: Conversation not found
- 500: Search unavailable (Postgres down, fail fast)
- 504: Search timeout (> 2s)
```

**Edge Cases & Solutions:**

| Case | Handling | Rationale |
|------|----------|-----------|
| **Message arrives during search** | May not appear if indexed after search starts | Acceptable; re-searching catches it |
| **Soft-deleted message** | Hidden from search completely | Never appears in results |
| **Search in thread (depth 1+)** | Return with parent context | Show full context for relevance |
| **Secret chats** | Searched on the device only | Server can't read them |
| **1000+ results** | Cap at 1000, return `has_more: true` | Pagination; user refines query |
| **Special characters in query** | Replaced with spaces before searching | "bug@fix" → "bug" and "fix" separate |
| **User deleted, searches old message** | Deleted message never appears in results | Soft delete hides it |
| **Concurrent searches from same user** | 2nd search queued (1 per user limit) | Prevents Postgres overload |
| **Deleted message, then searched** | Deleted message won't appear in results | Soft delete before search OK; already hidden |
| **Search + read receipt interaction** | Clicking result marks message as read | Advances `read_seq` |

**Monitoring & Alerting:**

| Metric | Target | Alert |
|--------|--------|-------|
| **Search latency (p99)** | < 500ms | Alert if > 1s for 2 consecutive checks |
| **Search error rate** | < 0.1% | Alert if > 1% errors |
| **Postgres FTS query time** | < 100ms | Alert if > 500ms |

**What NOT to Monitor for MVP:**
- Index staleness (eventual consistency OK post-MVP)
- Offline search (feature doesn't exist)
- Multi-device consistency delays (strong consistency for MVP)

**Performance Expectations:**

- **Single conversation search:** 50-100ms typical (Postgres FTS on GIN index)
- **1000 concurrent searches:** <500ms latency (Postgres connection pooling)
- **Index size:** ~10% of message content size (compressed vector)

**Testing Checklist:**

- [ ] Search with soft-deleted messages (verify not in results)
- [ ] Search with threaded messages (verify parent context shown)
- [ ] Prefix matching ("hel" finds "hello")
- [ ] Pagination (offset/limit boundary conditions)
- [ ] Concurrent searches (verify 1 per user limit)
- [ ] Special characters in query (verify no query errors)
- [ ] Latency < 500ms on single conversation
- [ ] Error handling: Postgres down, timeout, invalid query
- [ ] Load test: 1000 searches/sec across 100 users
- [ ] Read receipt interaction: click result marks as read

**Post-MVP Roadmap:**

- **Search Caching:** 60s per query cache with invalidation on new message
- **Search in Media:** Image OCR, video captions searchable
- **Offline Search:** Cached messages searchable locally
- **Saved Searches:** Bookmark/name searches

---

### 12) Chat Folders

**Overview:** Users sort their chats into custom folders, e.g. "Friends". (Called folders because "groups" already means group chats.)

- **Top row:** `All · Unread · Groups · Repos · Friends · +`
- "All" is always first, then the suggestions, then the user's own folders. `+` creates a new one
- Folders are private to each user
- A chat can be in several folders
- Deleting a folder doesn't delete its chats

---

### 13) Archive Chats

**Overview:** Hide a chat from the main list without deleting it. (Not the same as cold storage, which moves old messages.)

- Hides the chat for that user only
- Stays archived when new messages arrive
- Can be unarchived any time

---

### 14) @Mentions

- Typing `@` suggests people in the chat
- The mentioned person gets a notification
- Adds a `mentions:` filter to [[#3) Advanced Search]]

---

## B) Advanced Functional Requirements:

### 1) Translations

All three options are personal. Nobody can set a language for someone else.

| Option | How it works |
|--------|--------------|
| **App language** | Chosen during setup; changes every menu and button. Any language the translator supports (about 100) |
| **Received message language** | Off by default (no translation). If the user picks a language, every message they receive appears in it |
| **One-off** | A "Translate" button under each message |

- Translated messages have a "Show original" link
- Code blocks and secret chats are never translated
- **Service:** Cloudflare Workers AI (free), with LibreTranslate as the backup choice. Keep it in one Java class, so it can be swapped
- If the service fails or the free limit runs out, show the original message
- Build the app language in from the start: all text in the UI comes from language files. A script translates the English file into every other language with Cloudflare once and saves the results in the repo. If a label is missing, show the English one

### 2) Internal Notes per Chat

**Personal notes (every chat):**
- Each chat works like a folder that can hold many Markdown notes, visible only to the user who wrote them
- "New note" opens a tab beside the chat and saves as the user types. Close it any time, and create as many as needed
- A notes page lists all of the user's notes, newest first. Filter by chat or use [[#3) Advanced Search]]

**Shared notes (repo rooms only, optional):**
- Sharing a personal note makes a copy, so the original stays private
- Anyone in the room can edit at the same time, like Google Docs

**Editor:** Milkdown for both. Personal notes turn off co-editing and hide the toolbar. Co-editing syncs with `y-supabase` (test it early, it's a small community project), and Spring saves the note

### 3) Advanced Search

Searches all of the user's chats or notes, with Discord-style filters. Uses Postgres, not Elasticsearch.

| Filter | Finds |
|--------|-------|
| `from:alice` | Sent by Alice |
| `to:bob` | Sent in the 1-1 chat with Bob |
| `in:team` | Sent in that group or repo room |
| `mentions:alice` | Mentions Alice |
| `has:image` | Also `video`, `file`, `link`, `code` |
| `before:` `after:` | By date |

### 4) Secret Chats (E2EE)

- Opt-in, 1-1 and text only; normal chats are not end-to-end encrypted
- Turned on with a switch when starting a new chat. Secret chats look clearly different from normal ones, so users always know which they're in
- Work only on the two devices that started them
- Server stores only encrypted text: no forwarding, no server search or translation
- Use an established encryption library, not our own

### 5) Repo Rooms

**Overview:** A third type of chat, separate from 1-1 and group chats. Each room is linked to one **public** GitHub repo. No private repos.

```
┌─ Chats ─┬─ Repo (main area) ──────────────┬─ Room chat ─┐
│         │ Overview · Files · PRs · Issues │             │
│         │ · Activity · Notes              │             │
└─────────┴─────────────────────────────────┴─────────────┘
```

- **Shared by everyone in the room:** chat, activity and shared notes. Not live viewing of the same file
- **Joining:** through a link someone shares. Non-members see only the repo name and an "Ask to join" button, and an admin approves them. They don't need to be a GitHub collaborator
- **Activity tab:** PRs, branches, issues, builds and releases. Only merged PRs, failed builds and releases also post in the chat, without push notifications
- **Updates:** Spring checks GitHub every 2-3 minutes, plus a refresh button. No webhooks

**Repo links in other chats:** A pasted GitHub link becomes a card. Opening it shows the same repo viewer in a side panel, only for that user.

**Getting repo info:** GitHub pages can't be embedded, so we get the data from GitHub's API and draw our own read-only pages. Spring makes the requests with one server token and caches them in Redis.

| What we show | How we get it |
|--------------|---------------|
| Overview: README, branches, releases | One combined GitHub request (GraphQL) |
| File list | One request for most repos (Git Trees API) |
| A file's code | One request when opened, colored with Shiki |
| PRs, issues, builds | One request each |

### 6) Code Snippets and Text Formatting

- **Code snippets:** Code blocks with syntax highlighting
- **Text formatting:** Bold, italic, lists, inline code
- Both are Markdown inside a normal message, so they need no API calls

### 7) Monitoring

- One Grafana Cloud dashboard (free plan) for Supabase and Spring Boot
- Alerts for downtime, errors and slow messages
- Spring's monitoring pages (`/actuator`) must not be public

## C) Considerations:

### 1) Programming Language
- **Frontend:** JavaScript (React/Vue ecosystem, fast dev, strong UX libraries)
- **Backend:** Java (Spring Boot, type-safe, scalable, production-ready)

### 2) Database & Backend
- **Backend:** Spring Boot handles every read and write; browsers can't access the tables directly
- **Primary:** Supabase (PostgreSQL + Realtime + Auth + Storage)
- **What Supabase provides:** Auth (JWT), Postgres DB, Realtime WebSocket channels, File storage
- **Browser requests:** go to the Vercel address, which forwards `/api/*` to Spring on the laptop (see [[#6) Registrations and Authentication]])

**Row Level Security (RLS):** a second lock, in case a check in Spring is ever missed.
- Supabase puts every table on the public internet by default, readable with the publishable key (which is visible in the website). So **RLS is on for every table, with no rules**, which blocks all browser access
- Spring connects to Postgres directly as the table owner, so RLS doesn't stop it. Spring does its own access checks (see [[Rules]])
- **Realtime:** the one place browsers need rules. A user may only listen on their own `user:{id}` channel, and on `chat:{id}` / `presence:{id}` channels for chats they belong to. Browsers may send only typing and presence events
- **Storage:** buckets are private. Uploading and viewing use short-lived links created by Spring
- A test proves the publishable key can't read or write any table

```
Browser ──send──▶ Spring Boot ──save──▶ Supabase Postgres
                      ├──live──▶ Supabase Realtime ──▶ recipients
                      └──event─▶ Kafka ──▶ notifications, auto-translation
```

- **Hot Storage (Redis):** Last 50 messages of active chats, used when opening a chat
  - Save to Postgres first, then Redis. If Redis fails, chat still works
  - Editing or deleting a message clears that chat's cache
  - Spring still checks access before returning cached messages
- **Warm Storage (Supabase Postgres):** Messages from the last 90 days, used for scrolling and search
- **Cold Storage (Supabase Storage, S3-compatible):** All media, plus messages older than 90 days
  - A scheduled Spring job writes old message text to a JSON file, then clears it from Postgres. The row stays, so threads and deletes still work
  - Scrolling back past 90 days loads the text from that file
  - Deleting an archived message also removes it from the file
  - 90 days is a setting. Demo it with stub messages that have old dates

### 3) Delivery Semantics
- **Strategy:** At-least-once delivery + decoupling of messages
- **Implementation:** Postgres for guaranteed delivery (save first), Kafka for background jobs

### 4) Protocol Choice
- **Real-time Communication:** WebSockets via Supabase Realtime channels
- **Supabase handles:** WebSocket connection management, reconnection, subscriptions
- **Fallback:** Polling for clients with WebSocket restrictions

### 5) Message Queues
- **Queue System:** Kafka, for background jobs only (notifications, auto-translation). If it goes down, chat still works
- **Save first:** The message and its `outbox_events` row are saved together, so no event is lost
- **IDs only:** Events carry no message text, so deleted messages don't stay in Kafka
- **Routing:** Partition-per-conversation (using conversation_id as key) to ensure message ordering



## D) Non-Functional Requirements:

### 1) Scalability (Basic)

**What:** System handles increasing users and concurrent connections without degradation.

**How:**
- **Horizontal scaling:** Backend services run on multiple instances behind a load balancer
- **Database sharding:** Partition user/conversation data by user_id or conversation_id to distribute load
- **WebSocket load balancing:** Handled by Supabase Realtime
- **Message queue partitioning:** Kafka partitions ensure scalable, ordered message processing

### 2) Reliability

**What:** System guarantees message delivery and recovery from failures.

**How:**
- **Message persistence:** All messages written to Postgres before confirming to client (durability)
- **At-least-once delivery:** Clients retry until the message is saved; `client_id` prevents duplicates
- **Database replication:** Postgres replicas provide failover if primary goes down
- **Offline messages:** Stay in Postgres; delivered on next sync
- **Graceful degradation:** If Redis fails, Postgres fallback ensures no message loss

### 3) Security

**What:** System protects user data and prevents unauthorized access.

**How:**
- **Authentication:** JWT tokens for user sessions, secure password hashing (bcrypt/Argon2)
- **Authorization:** Role-based access control (RBAC) for group operations and admin actions
- **Secure transport:** WSS (WebSocket Secure) with TLS for all connections
- **End-to-end encryption (E2E):** Secret chats only (see [[#4) Secret Chats (E2EE)]])
- **Input validation:** Sanitize message content to prevent XSS, SQL injection
- **Rate limiting:** Throttle API endpoints (e.g., max 10 messages/second per user) to prevent abuse

### 4) Low Latency

**What:** System delivers messages and responds to queries with minimal delay.

**How:**
- **Hot caching:** Redis stores the last 50 messages of active chats for instant retrieval
- **Cursor-based pagination:** Fetch only N messages per request; use cursor tokens to avoid re-scanning entire history
- **WebSocket push:** Server pushes messages to online users instead of polling (reduces round-trips)
- **Connection pooling:** Reuse DB connections to reduce handshake overhead
- **CDN for media:** Store media assets (images/videos/files) on CDN for geographic proximity to users
- **Database indexes:** Index on (conversation_id, seq) for fast history queries


## E) Data Model

Each block is a Postgres table and a Spring entity. `?` means optional. Where other sections say `chat_id` or `sequence_number`, use `conversation_id` and `seq`.

```
1. profiles
   id              uuid   PK, same as the Supabase login id
   username        text   unique
   github_username?       set by GitHub login
   display_name    text
   avatar_path?, bio?, dnd_message?
   app_language    text   menus and buttons
   message_language?      received messages; empty = no translation
   dnd             bool
   last_seen_at?, created_at

2. conversations
   id              uuid   PK
   type            direct | group | repo | secret
   name?, avatar_path?    groups and repo rooms
   direct_key?     text   unique; stops duplicate 1-1 chats
   history_open    bool   can new members see old messages?
   last_seq        bigint number of the latest message
   created_by, created_at, last_message_at?

3. conversation_members
   conversation_id + user_id   PK
   role              member | admin
   history_from_seq  bigint  first message they may see
   left_at_seq?      bigint  last message they may see
   delivered_seq     bigint  drives ✓✓ grey
   read_seq          bigint  drives ✓✓ blue and unread count
   device_key_id?            secret chats only
   archived_at?              set if this user archived the chat
   joined_at

4. messages
   id              uuid   PK
   conversation_id, sender_id
   seq             bigint unique per conversation
   client_id       uuid   unique per sender; blocks duplicates
   kind            text | media | system ("Bob joined")
   content?        text   empty if deleted, secret or archived
   ciphertext?     text   secret chats only
   reply_to_id?           message being quoted
   thread_root_id?        first message of the thread
   forwarded_from_user_id?, forwarded_from_conversation_id?
   archive_id?            set once moved to cold storage
   has_link, has_code     bool, for search filters
   created_at, edited_at?, deleted_at?

5. attachments
   id, uploaded_by
   message_id?            empty until the message is sent
   kind            image | video | audio | document
   path, thumbnail_path?, file_name, mime_type, size_bytes
   width?, height?, duration_ms?

6. user_devices           push notifications
   id, user_id
   fcm_token       text   unique
   device_type     android | ios | web
   is_active, last_seen_at

7. device_keys            secret chats
   id, user_id, public_key, created_at, revoked_at?

8. outbox_events          waiting to be sent to Kafka
   id, event_type, conversation_id, message_id,
   created_at, published_at?

9. message_archives       cold storage files
   id, conversation_id, path, created_at

10. notes                 personal, only the author can see them
   id, conversation_id, author_id,
   title, content (Markdown), created_at, updated_at

11. message_translations
   message_id + language  PK
   content, created_at

12. chat_folders          private to each user
   id, user_id, name, position

13. chat_folder_items     a chat can be in several folders
   folder_id + conversation_id   PK

14. repo_rooms
   conversation_id        PK
   repo_owner, repo_name, last_checked_at?

15. repo_activity         the Activity tab
   id, conversation_id
   github_id       text   unique per room; blocks duplicates
   kind            pr | branch | issue | build | release
   title, url, actor, happened_at

16. join_requests         "Ask to join" a repo room
   id, conversation_id, user_id
   status          pending | approved | declined
   created_at

17. shared_notes          repo rooms only
   id, conversation_id, created_by,
   title, content (Markdown), doc_state (for co-editing),
   created_at, updated_at

18. message_mentions
   message_id + user_id   PK
```


## F) API List

### Base Features

All paths start with `/api/v1`. Spring identifies the user from their login token and checks access on every call.

**Rules:**
- Anyone who finds your username can message you first
- Messages can be deleted by the sender, plus admins in groups
- Messages can be edited by the sender for **1 hour**, and then show an "edited" label
- Files upload straight to Supabase Storage, not through Java

**Server check**

| Call | Does |
|------|------|
| `GET /health` | Public, no login needed. Returns `{"status":"ok"}` so the website knows the server is on |

**Login and profile** (Supabase handles GitHub and Google login)

| Call | Does |
|------|------|
| `GET /auth/login?provider=` | Start a GitHub or Google login |
| `GET /auth/callback` | Finish the login: sets the refresh token cookie, then opens the app |
| `POST /auth/demo` | Log in as Alice or Bob (also sets the cookie) |
| `POST /auth/token` | New access token, using the cookie |
| `POST /auth/logout` | End the session and clear the cookie |
| `GET /me` | Your profile, created on first login |
| `PATCH /me` | Edit name, bio, DND, app language, received message language |
| `GET /users?q=` | Find people |

**1-1 and group chats**

| Call | Does |
|------|------|
| `GET /conversations` | Chat list with last message and unread count; filter by folder or archived |
| `POST /conversations` | Start a 1-1 (reopens an existing one) or a group |
| `GET /conversations/{id}` | Details and members |
| `PATCH /conversations/{id}` | Change group name, picture, history setting (admin) |
| `POST /conversations/{id}/members` | Add people (admin) |
| `PATCH /conversations/{id}/members/{userId}` | Make or remove admin (admin) |
| `DELETE /conversations/{id}/members/{userId}` | Remove someone (admin), or leave |

**Messages, history, threads, forwards**

| Call | Does |
|------|------|
| `GET /conversations/{id}/messages` | 50 messages: `before` to scroll up, `after` to catch up, `around` to jump to a search result |
| `POST /conversations/{id}/messages` | Send a message or reply |
| `PATCH /messages/{id}` | Edit (within 1 hour) |
| `DELETE /messages/{id}` | Delete |
| `GET /messages/{id}/thread` | Open a thread |
| `POST /messages/{id}/forward` | Forward to up to 5 chats or people; each one gets its own `client_id` |

**Receipts, media, notifications, search**

| Call | Does |
|------|------|
| `PUT /conversations/{id}/receipts` | Update delivered and read ticks |
| `POST /uploads` | Get a link to upload a file |
| `GET /attachments/{id}` | Get a temporary link to view a file |
| `POST /devices` | Turn on notifications |
| `DELETE /devices/{id}` | Turn them off, or log out |
| `POST /conversations/{id}/search` | Search a chat |

**Folders and archive**

| Call | Does |
|------|------|
| `GET /folders`, `POST /folders` | List or create folders |
| `PATCH /folders/{id}`, `DELETE /folders/{id}` | Rename, reorder or delete |
| `PUT` or `DELETE /folders/{id}/conversations/{convId}` | Add or remove a chat |
| `PUT` or `DELETE /conversations/{id}/archive` | Archive or unarchive |

**Live updates** (Supabase Realtime, no API calls)

| Channel | Carries |
|---------|---------|
| `user:{id}` | New, edited and deleted messages; ticks; chat, folder and archive changes. All of a user's devices listen here, which is how multi-device sync works |
| `chat:{id}` | Typing |
| `presence:{id}` | Online status |

### Advanced Features

**Translation and search**

| Call | Does |
|------|------|
| `POST /messages/{id}/translate` | Translate one message |
| `POST /search` | Search all your messages or notes, with filters |

**Notes**

| Call | Does |
|------|------|
| `GET /notes` | All your notes, newest first |
| `GET /conversations/{id}/notes`, `POST` (same path) | List or add your notes in a chat |
| `PATCH /notes/{id}`, `DELETE /notes/{id}` | Edit or delete your note |
| `POST /notes/{id}/share` | Copy your note into the repo room's shared notes |
| `GET /conversations/{id}/shared-notes`, `POST` (same path) | List or add shared notes (repo rooms) |
| `PATCH /shared-notes/{id}`, `DELETE /shared-notes/{id}` | Save or delete a shared note |

**Repo viewer** (any public repo)

| Call | Does |
|------|------|
| `GET /github/preview?url=` | Details for a link card |
| `GET /repos/{owner}/{repo}` | Overview: README, branches, releases |
| `GET /repos/{owner}/{repo}/files?branch=` | File list |
| `GET /repos/{owner}/{repo}/file?branch=&path=` | One file's code |
| `GET /repos/{owner}/{repo}/pulls`, `/issues`, `/builds` | PRs, issues, builds |

**Repo rooms**

| Call | Does |
|------|------|
| `GET /me/repos` | Your public GitHub repos, to create a room from |
| `POST /conversations` (type `repo`) | Create a room from a public repo |
| `GET /conversations/{id}/preview` | What non-members see: the repo name and "Ask to join" |
| `POST /conversations/{id}/join-requests` | Ask to join |
| `GET /conversations/{id}/join-requests` | See requests (admin) |
| `PATCH /conversations/{id}/join-requests/{requestId}` | Approve or decline (admin) |
| `GET /conversations/{id}/activity` | Activity tab |
| `POST /conversations/{id}/refresh` | Check GitHub now |

**Secret chats** (sending uses the normal message call, with encrypted text)

| Call | Does |
|------|------|
| `POST /device-keys` | Register this device |
| `POST /conversations` (type `secret`) | Invite someone |
| `POST /conversations/{id}/accept` | Accept, which ties the chat to that device |

**Live updates**

| Channel | Carries |
|---------|---------|
| `user:{id}` | Also translations, mentions, join requests and repo activity |
| `note:{id}` | Co-editing a shared note |


## G) Screens and States

### Screens

| Screen | Includes |
|--------|----------|
| **Login** | GitHub, Google, "Try as Alice", "Try as Bob" |
| **Setup and first screen** | Profile and languages, then: find someone, create a group, create a repo room |
| **Chat list** | Folders, search button, archived chats, New button |
| **New button** | One button that opens a small menu: New chat, New group, New repo room. Secret chat is a switch inside New chat |
| **Archived chats** | List, with unarchive |
| **Quick search** | `Ctrl+K` (`Cmd+K` on Mac) or the search button. A centered overlay, like Spotlight or PowerToys Run. Finds people, chats, messages and notes. Arrow keys to move, Enter to open, Esc to close |
| **Advanced search** | Its own tab with filters and results, also reachable from quick search |
| **Chat** | Messages, media, code, link cards, replies, ticks, typing, online status |
| **Message menu** | Reply, forward, copy, translate, edit, delete. Editing happens in place; deleting asks for confirmation |
| **Thread** | The thread, plus the "Bob replied in a thread" notice in the chat |
| **Group** | New group, group info, edit group, member picker |
| **Repo room** | New repo room, the room itself, repo side panel, ask to join, admin approval list |
| **Notes** | A chat's note list and note tab, page of all notes, live editing in repo rooms |
| **Secret chat** | Invite, accept, chat |
| **Forward picker, media viewer** | Up to 5 chats; images and video |
| **Settings** | Profile, languages, notifications, do not disturb, log out |

`Ctrl+K` replaces the browser's own shortcut (jump to the search bar) only while our tab is open, the same as GitHub and Slack.

### States

| Area | States |
|------|--------|
| **Message** | Sending, failed with retry, sent / delivered / read, edited. Deleted messages disappear; "Message deleted" shows only in quotes and threads |
| **Translation** | Translating, translated with "Show original", failed (shows the original) |
| **Chat** | Typing, online status, unread divider, jump to latest, upload progress, file too large |
| **Group** | Removed or left: the chat becomes read-only |
| **Empty** | No chats, each empty folder, no archived chats, no notes, no search results |
| **Repo room** | Join request pending or declined, repo not found or private, GitHub busy (shows saved data with "Updated 10 min ago") |
| **Secret chat** | Invite pending, invite declined, "This chat is on another device" |
| **Shared note** | Other people's cursors, saving / saved |
| **Login** | Login failed, session expired (log in and return to the same page, keeping unsent messages) |
| **Connection** | Reconnecting (small banner), server offline (full page) |
| **Notifications** | Permission prompt after the first message is sent, not at login |

Repo room links don't expire, because the link alone gives no access; an admin still approves.

### Language Rules

- The app and its messages can be in any language
- **Right-to-left languages** (Arabic, Urdu, Hebrew): the whole layout mirrors, including arrows and menus. Code, links and file paths stay left-to-right
- In CSS use `start` / `end` instead of `left` / `right`, so the browser does the mirroring
- Each message sets its own direction (`dir="auto"`), so an Arabic message reads correctly in an English app
- **Fonts:** one main font, then the device's own font for languages it doesn't cover. No Noto Sans
- Test every label at 40% longer than English. Test screens in English, French, Hindi (needs a taller line height), Arabic (mirrored) and Japanese


## H) Still to Document

- [x] API list for base features
- [x] API list for advanced features
- [x] Details for translation, notes and repo rooms
- [ ] Screens and UI designs (being planned in Claude Design, to be attached here)
- [x] Folder structure, build order and "done when" checks (in [[Agent Plan]])
- [x] Agent plan ([[Agent Plan]])
- [ ] Setup: accounts, keys, how to run (written during stage 1)


# References:

1) System Design Handbook - https://www.systemdesignhandbook.com/guides/design-a-chat-system/#defining-the-problem-and-requirements-for-a-chat-system
2) Design Whatsapp - https://www.systemdesignhandbook.com/guides/design-whatsapp/
3) Design Slack - https://www.systemdesignhandbook.com/guides/design-slack/
4) https://www.mirrorfly.com/blog/chat-app-system-design/#Lets_Break_Down_The_Messaging_App_Architecture_of_2_Most_Popular_Apps
5) https://primocys.com/blog/top-10-features-your-chat-app-users-will-love/#toc-0
6) https://algoroq.io/system-design/design-read-receipts/
7) https://algoroq.io/system-design/design-whatsapp/
8) https://algoroq.io/system-design/design-presence-indicator/
9) https://7onic.design/components/typing-indicator
10) https://medium.com/@ramesh200212/building-a-scalable-real-time-typing-indicator-system-a-deep-dive-into-distributed-architecture-5f14b331c4ab







