import { authFetch, type Me } from '../session/session'

// The chat API calls this stage uses. Every one goes through authFetch (token, one refresh on 401).
export class ApiError extends Error {
  readonly status: number
  /** status 0 means no answer at all (offline, or the 20 s limit). */
  constructor(status: number) {
    super(`API ${status}`)
    this.status = status
  }
}
export type User = { id: string; username: string; display_name: string; avatar_path?: string | null; demo?: boolean }
/** The cursors and joined_at are what the ticks of your own messages are worked out from. */
export type Member = User & { role: string; delivered_seq?: number; read_seq?: number; joined_at?: string }
/** The GitHub repo of a repo room (the conversation's `repo` is set for repo rooms only). */
export type Repo = { owner: string; name: string; owner_verified: boolean }
/** `history_open` (new members see older messages) is null in a 1-1 and for someone who left; `left_at_seq` is set once you left or were removed. */
export type Conversation = { id: string; type: string; members: Member[]; name: string | null; history_open?: boolean | null; left_at_seq?: number | null; repo?: Repo | null; description?: string | null; has_photo?: boolean; muted?: boolean; muted_until?: string | null }
/** A saved text message. `seq` is the order inside its chat; time never decides order. */
export type Attachment = { id: string; kind: 'image' | 'video' | 'audio' | 'document'; file_name: string; mime_type: string; size_bytes: number; width: number | null; height: number | null; duration_ms: number | null; has_thumbnail: boolean }
/** The message a reply answers, cut to 200 characters; `deleted` or null content shows "Message deleted". */
export type Quote = { id: string; sender_id: string; kind: string; content: string | null; deleted: boolean; attachment: Attachment | null }
export type Message = {
  id: string; conversation_id: string; sender_id: string; seq: number; client_id: string; kind: string; content: string; created_at: string; edited_at?: string | null; deleted_at?: string | null; attachments?: Attachment[]
  reply_to_id?: string | null; thread_root_id?: string | null; reply_to?: Quote | null; forwarded_from_user_id?: string | null
  forwarded_from?: { display_name: string | null; conversation_name: string | null } | null
}
export type ListItem = { id: string; type: string; created_at: string; other_user: User | null; last_message: Message | null; unread_count: number; name: string | null; archived_at?: string | null; folder_ids?: string[]; muted?: boolean; muted_until?: string | null }
/** `has_more` is older messages; `has_more_after` (only in an `around` answer) is newer ones. */
export type MessagePage = { messages: Message[]; has_more: boolean; has_more_after?: boolean; change_seq?: number }

export async function call<T>(url: string, init?: RequestInit): Promise<T> {
  let r: Response
  try {
    r = await authFetch(url, init)
  } catch (e) {
    if (init?.signal?.aborted) throw e // we cancelled it ourselves
    throw new ApiError(0)
  }
  if (!r.ok) throw new ApiError(r.status)
  return (r.status === 204 ? undefined : r.json()) as Promise<T>
}
/** GET /github/preview: what a link card shows. kind is repo, pull, issue, tree or blob. */
export type LinkPreview = { data: { kind: string; number: number | null; repo: { full_name: string; description: string | null; language: string | null; stars: number } }; stale: boolean }
export const getLinkPreview = (url: string) => call<LinkPreview>(`/api/v1/github/preview?url=${encodeURIComponent(url)}`)
export const json = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

export type GitHubPerson = { login: string; avatar_url: string | null; html_url: string; on_app: (User & { github_username: string | null }) | null }
export const searchGithub = (q: string, signal?: AbortSignal) => call<GitHubPerson[]>(`/api/v1/github/users?q=${encodeURIComponent(q)}`, { signal })
export const searchUsers = (q: string, signal?: AbortSignal) => call<User[]>(`/api/v1/users?q=${encodeURIComponent(q)}`, { signal })
/** 201 (new) and 200 (already there) both give the chat. */
export const startDirect = (userId: string, signal?: AbortSignal) => call<Conversation>('/api/v1/conversations', { ...json({ type: 'direct', user_id: userId }), signal })
export const getConversation = (id: string, signal?: AbortSignal) => call<Conversation>(`/api/v1/conversations/${encodeURIComponent(id)}`, { signal })
export const listConversations = (signal?: AbortSignal) => call<ListItem[]>('/api/v1/conversations', { signal })
export type MePatch = { display_name?: string; bio?: string; status?: string; app_language?: string; dnd?: boolean; dnd_from?: string; dnd_until?: string; dnd_timezone?: string; dnd_allow_mentions?: boolean; message_language?: string | null }
export const patchMe = (body: MePatch) =>
  call<Me>('/api/v1/me', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

/** 50 messages, oldest first: the newest ones, or those before / after a seq. has_more says whether more exist in that direction. */
export const getMessages = (id: string, from: { before?: number; after?: number; around?: number } = {}, signal?: AbortSignal) => {
  const q = from.before !== undefined ? `?before=${from.before}` : from.after !== undefined ? `?after=${from.after}` : from.around !== undefined ? `?around=${from.around}` : ''
  return call<MessagePage>(`/api/v1/conversations/${encodeURIComponent(id)}/messages${q}`, { signal })
}
/** Edited and deleted messages since a change number, oldest change first (a deleted one has no content). Repeat while has_more. */
export const getChanges = (id: string, since: number) => call<{ messages: Message[]; has_more: boolean; change_seq: number }>(`/api/v1/conversations/${encodeURIComponent(id)}/changes?since=${since}`)
/** Sender only, within an hour (409 after). 200 gives the message. */
export const editMessage = (id: string, content: string) => call<Message>(`/api/v1/messages/${encodeURIComponent(id)}`, patch({ content }))
/** The sender, or an admin of a group. 204, also when it was already deleted. */
export const deleteMessage = (id: string) => call<void>(`/api/v1/messages/${encodeURIComponent(id)}`, { method: 'DELETE' })
/** 201 (saved now) and 200 (this client_id was already saved) both give the message. */
export const sendMessage = (id: string, clientId: string, content: string, replyToId?: string) =>
  call<Message>(`/api/v1/conversations/${encodeURIComponent(id)}/messages`, json({ client_id: clientId, content, ...(replyToId ? { reply_to_id: replyToId } : {}) }))

/** The root (only on the first page, and only if the caller may see it) and its replies, oldest first, 50 a page. */
export type Thread = { root: Message | null; messages: Message[]; has_more: boolean }
export const getThread = (messageId: string, after = 0, signal?: AbortSignal) => call<Thread>(`/api/v1/messages/${encodeURIComponent(messageId)}/thread?after=${after}`, { signal })
/** One copy per chat, each with its own client_id so a repeated request saves nothing twice. 1 to 5 chats. */
export const forwardMessage = (messageId: string, to: { conversation_id: string; client_id: string }[]) => call<{ messages: Message[] }>(`/api/v1/messages/${encodeURIComponent(messageId)}/forward`, json({ destinations: to }))

/** A chat filter: the suggested ones (unread, groups, repos) have a fixed id and no name; the person's own have a name. */
export type Folder = { id: string; kind: 'suggested' | 'own'; name: string | null; position: number | null }
export type FolderList = { folders: Folder[]; archived_count: number }

// The folder and archive writes answer 204 with no body.
async function send(url: string, method: string, body?: unknown) {
  let r: Response
  try {
    r = await authFetch(url, { method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })
  } catch {
    throw new ApiError(0)
  }
  if (!r.ok) throw new ApiError(r.status)
}
export const listFolders = () => call<FolderList>('/api/v1/folders')
/** 409 at 20 folders. */
export const createFolder = (name: string) => call<Folder>('/api/v1/folders', json({ name }))
export const renameFolder = (id: string, name: string) => call<Folder>(`/api/v1/folders/${encodeURIComponent(id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) })
export const deleteFolder = (id: string) => send(`/api/v1/folders/${encodeURIComponent(id)}`, 'DELETE')
export const setInFolder = (folderId: string, chatId: string, on: boolean) => send(`/api/v1/folders/${encodeURIComponent(folderId)}/conversations/${encodeURIComponent(chatId)}`, on ? 'PUT' : 'DELETE')
export const setArchived = (chatId: string, on: boolean) => send(`/api/v1/conversations/${encodeURIComponent(chatId)}/archive`, on ? 'PUT' : 'DELETE')
export const listArchived = (signal?: AbortSignal) => call<ListItem[]>('/api/v1/conversations?archived=true', { signal })

/** A new group; the creator is its admin. 201 gives the chat. */
export const createGroup = (name: string, userIds: string[], signal?: AbortSignal) => call<Conversation>('/api/v1/conversations', { ...json({ type: 'group', name, user_ids: userIds }), signal })

/** Step 1 of a file: the server records it and hands out a one-time link to PUT the bytes to. 413 too big, 415 type, 429 too many unfinished. */
export const requestUpload = (chatId: string, f: { name: string; type: string; size: number }, signal?: AbortSignal) =>
  call<{ attachment: Attachment; upload_url: string }>('/api/v1/uploads', { ...json({ conversation_id: chatId, file_name: f.name, mime_type: f.type, size_bytes: f.size }), signal })
/** Step 3: the message that holds the uploaded files. Caption optional. 409 `upload_incomplete` means a file was not fully sent. */
export const sendFiles = (chatId: string, clientId: string, attachmentIds: string[]) =>
  call<Message>(`/api/v1/conversations/${encodeURIComponent(chatId)}/messages`, json({ client_id: clientId, attachment_ids: attachmentIds }))
/** A link that works for 5 minutes. */
export const getAttachmentUrl = (id: string) => call<{ url: string; expires_in: number }>(`/api/v1/attachments/${encodeURIComponent(id)}`)

const patch = (body: unknown): RequestInit => ({ method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
const members = (id: string) => `/api/v1/conversations/${encodeURIComponent(id)}/members`
/** Admin only: name and/or whether new members see older messages. */
export const updateGroup = (id: string, body: { name?: string; history_open?: boolean }) => call<Conversation>(`/api/v1/conversations/${encodeURIComponent(id)}`, patch(body))
/** Admin only: people already in are skipped. */
export const addMembers = (id: string, userIds: string[]) => call<Conversation>(members(id), json({ user_ids: userIds }))
/** Admin only: 409 if no admin would be left. */
export const setRole = (id: string, userId: string, role: 'admin' | 'member') => call<Conversation>(`${members(id)}/${encodeURIComponent(userId)}`, patch({ role }))
/** Delete a chat for me: a 1-1 is hidden with its history (a new message brings it back), a group is left first, then hidden for good. 204, repeatable; 404 not a member. */
export const hideChat = (id: string) => call<void>(`/api/v1/conversations/${encodeURIComponent(id)}`, { method: 'DELETE' })
/** Leave (your own id) or, as an admin, remove someone. 204 also when they were already gone. */
export const removeMember = (id: string, userId: string) => call<void>(`${members(id)}/${encodeURIComponent(userId)}`, { method: 'DELETE' })

const chat = (id: string) => `/api/v1/conversations/${encodeURIComponent(id)}`
/** Raise your delivered and/or read cursor (they only go up). 403 once you left. */
export const putReceipts = (id: string, body: { delivered_seq?: number; read_seq?: number }) => call<{ delivered_seq: number; read_seq: number }>(`${chat(id)}/receipts`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
/** Tell the chat's other members you are typing (or stopped). A hint: the server may drop it. */
export const postTyping = (id: string, isTyping: boolean) => call<void>(`${chat(id)}/typing`, json({ is_typing: isTyping }))

/** What any signed-in person may see of another: never email or settings. */
export type UserCard = { id: string; username: string; display_name: string; avatar_path: string | null; github_username: string | null; bio: string | null; status: string | null; demo?: boolean }
export const getUser = (id: string, signal?: AbortSignal) => call<UserCard>(`/api/v1/users/${encodeURIComponent(id)}`, { signal })

/** GET /users/{id}/github: public GitHub numbers. 404 when they have no GitHub login; saved data with stale true when GitHub is busy. */
export type GithubProfile = {
  data: { login: string; html_url: string; created_at: string; followers: number; public_repos: number; contributions_total: number; days: { date: string; count: number }[]; languages: { name: string; percent: number }[] }
  fetched_at: string
  age_seconds: number
  stale: boolean
}
export const getGithubProfile = (id: string, signal?: AbortSignal) => call<GithubProfile>(`/api/v1/users/${encodeURIComponent(id)}/github`, { signal })
/** Search inside one chat: newest first, words match as prefixes. `total_count` stops at 1000. 504 = busy or too slow. */
export type SearchPage = { results: Message[]; total_count: number; has_more: boolean }
export const SEARCH_MAX = 200
export const searchChat = (chatId: string, query: string, offset = 0, signal?: AbortSignal) =>
  call<SearchPage>(`/api/v1/conversations/${encodeURIComponent(chatId)}/search`, { ...json({ query, limit: 20, offset }), signal })
/** The own profile again, with the do-not-disturb fields. */
export const getMeFresh = () => call<Me>('/api/v1/me')

/** Mute a chat until a time (ISO, in the future), or until it is turned back on. 204, and 204 again when already so. */
export const muteChat = (chatId: string, until?: string) => send(`/api/v1/conversations/${encodeURIComponent(chatId)}/mute`, 'PUT', until ? { until } : undefined)
export const unmuteChat = (chatId: string) => send(`/api/v1/conversations/${encodeURIComponent(chatId)}/mute`, 'DELETE')

/** This browser allowed notifications. `push_available` false: the server has no Firebase key yet, so nothing will be sent. */
export const registerDevice = (fcmToken: string) => call<{ id: string; push_available: boolean }>('/api/v1/devices', json({ fcm_token: fcmToken, device_type: 'web' }))
/** Called about once a minute while the app is open: a device seen in the last two minutes gets no push. 404 means the device is gone. */
export const deviceSeen = (id: string) => send(`/api/v1/devices/${encodeURIComponent(id)}/seen`, 'POST')
export const removeDevice = (id: string) => send(`/api/v1/devices/${encodeURIComponent(id)}`, 'DELETE')

/** Group photo, step 1: the server records it (jpeg, png or webp, 2 MiB at most) and hands out a link to PUT the bytes to. */
export const requestGroupPhoto = (f: { type: string; size: number }) => call<{ photo_id: string; upload_url: string }>('/api/v1/group-photos', json({ mime_type: f.type, size_bytes: f.size }))
/** Admin only. `description` "" clears it; `remove_photo` removes the photo; 409 means the photo was not uploaded. */
export const patchConversation = (id: string, body: { description?: string; photo_id?: string; remove_photo?: boolean }) =>
  call<Conversation>(`/api/v1/conversations/${encodeURIComponent(id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
export const getGroupPhotoUrl = (id: string) => call<{ url: string; expires_in: number }>(`/api/v1/conversations/${encodeURIComponent(id)}/photo`)
