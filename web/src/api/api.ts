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
export type User = { id: string; username: string; display_name: string }
export type Member = User & { role: string }
export type Conversation = { id: string; type: string; members: Member[]; name: string | null }
/** A saved text message. `seq` is the order inside its chat; time never decides order. */
export type Attachment = { id: string; kind: 'image' | 'video' | 'audio' | 'document'; file_name: string; mime_type: string; size_bytes: number; width: number | null; height: number | null; duration_ms: number | null; has_thumbnail: boolean }
/** The message a reply answers, cut to 200 characters; `deleted` or null content shows "Message deleted". */
export type Quote = { id: string; sender_id: string; kind: string; content: string | null; deleted: boolean; attachment: Attachment | null }
export type Message = {
  id: string; conversation_id: string; sender_id: string; seq: number; client_id: string; kind: string; content: string; created_at: string; attachments?: Attachment[]
  reply_to_id?: string | null; thread_root_id?: string | null; reply_to?: Quote | null; forwarded_from_user_id?: string | null
  forwarded_from?: { display_name: string | null; conversation_name: string | null } | null
}
export type ListItem = { id: string; type: string; created_at: string; other_user: User | null; last_message: Message | null; unread_count: number; name: string | null; archived_at?: string | null; folder_ids?: string[] }
/** `has_more` is older messages; `has_more_after` (only in an `around` answer) is newer ones. */
export type MessagePage = { messages: Message[]; has_more: boolean; has_more_after?: boolean }

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  let r: Response
  try {
    r = await authFetch(url, init)
  } catch (e) {
    if (init?.signal?.aborted) throw e // we cancelled it ourselves
    throw new ApiError(0)
  }
  if (!r.ok) throw new ApiError(r.status)
  return r.json() as Promise<T>
}
const json = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

export const searchUsers = (q: string, signal?: AbortSignal) => call<User[]>(`/api/v1/users?q=${encodeURIComponent(q)}`, { signal })
/** 201 (new) and 200 (already there) both give the chat. */
export const startDirect = (userId: string, signal?: AbortSignal) => call<Conversation>('/api/v1/conversations', { ...json({ type: 'direct', user_id: userId }), signal })
export const getConversation = (id: string, signal?: AbortSignal) => call<Conversation>(`/api/v1/conversations/${encodeURIComponent(id)}`, { signal })
export const listConversations = (signal?: AbortSignal) => call<ListItem[]>('/api/v1/conversations', { signal })
export const patchMe = (body: { display_name?: string; bio?: string; app_language?: string }) =>
  call<Me>('/api/v1/me', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

/** 50 messages, oldest first: the newest ones, or those before / after a seq. has_more says whether more exist in that direction. */
export const getMessages = (id: string, from: { before?: number; after?: number; around?: number } = {}, signal?: AbortSignal) => {
  const q = from.before !== undefined ? `?before=${from.before}` : from.after !== undefined ? `?after=${from.after}` : from.around !== undefined ? `?around=${from.around}` : ''
  return call<MessagePage>(`/api/v1/conversations/${encodeURIComponent(id)}/messages${q}`, { signal })
}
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
async function send(url: string, method: string) {
  let r: Response
  try {
    r = await authFetch(url, { method })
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

/** Search inside one chat: newest first, words match as prefixes. `total_count` stops at 1000. 504 = busy or too slow. */
export type SearchPage = { results: Message[]; total_count: number; has_more: boolean }
export const SEARCH_MAX = 200
export const searchChat = (chatId: string, query: string, offset = 0, signal?: AbortSignal) =>
  call<SearchPage>(`/api/v1/conversations/${encodeURIComponent(chatId)}/search`, { ...json({ query, limit: 20, offset }), signal })
