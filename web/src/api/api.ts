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
/** The cursors and joined_at are what the ticks of your own messages are worked out from. */
export type Member = User & { role: string; delivered_seq?: number; read_seq?: number; joined_at?: string }
/** The GitHub repo of a repo room (the conversation's `repo` is set for repo rooms only). */
export type Repo = { owner: string; name: string; owner_verified: boolean }
/** `history_open` (new members see older messages) is null in a 1-1 and for someone who left; `left_at_seq` is set once you left or were removed. */
export type Conversation = { id: string; type: string; members: Member[]; name: string | null; history_open?: boolean | null; left_at_seq?: number | null; repo?: Repo | null }
/** A saved text message. `seq` is the order inside its chat; time never decides order. */
export type Message = { id: string; conversation_id: string; sender_id: string; seq: number; client_id: string; kind: string; content: string; created_at: string; edited_at?: string | null; deleted_at?: string | null }
export type ListItem = { id: string; type: string; created_at: string; other_user: User | null; last_message: Message | null; unread_count: number; name: string | null }
export type MessagePage = { messages: Message[]; has_more: boolean; change_seq?: number }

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

export const searchUsers = (q: string, signal?: AbortSignal) => call<User[]>(`/api/v1/users?q=${encodeURIComponent(q)}`, { signal })
/** 201 (new) and 200 (already there) both give the chat. */
export const startDirect = (userId: string, signal?: AbortSignal) => call<Conversation>('/api/v1/conversations', { ...json({ type: 'direct', user_id: userId }), signal })
export const getConversation = (id: string, signal?: AbortSignal) => call<Conversation>(`/api/v1/conversations/${encodeURIComponent(id)}`, { signal })
export const listConversations = (signal?: AbortSignal) => call<ListItem[]>('/api/v1/conversations', { signal })
export const patchMe = (body: { display_name?: string; bio?: string; status?: string; app_language?: string }) =>
  call<Me>('/api/v1/me', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

/** 50 messages, oldest first: the newest ones, or those before / after a seq. has_more says whether more exist in that direction. */
export const getMessages = (id: string, from: { before?: number; after?: number } = {}, signal?: AbortSignal) => {
  const q = from.before !== undefined ? `?before=${from.before}` : from.after !== undefined ? `?after=${from.after}` : ''
  return call<MessagePage>(`/api/v1/conversations/${encodeURIComponent(id)}/messages${q}`, { signal })
}
/** Edited and deleted messages since a change number, oldest change first (a deleted one has no content). Repeat while has_more. */
export const getChanges = (id: string, since: number) => call<{ messages: Message[]; has_more: boolean; change_seq: number }>(`/api/v1/conversations/${encodeURIComponent(id)}/changes?since=${since}`)
/** Sender only, within an hour (409 after). 200 gives the message. */
export const editMessage = (id: string, content: string) => call<Message>(`/api/v1/messages/${encodeURIComponent(id)}`, patch({ content }))
/** The sender, or an admin of a group. 204, also when it was already deleted. */
export const deleteMessage = (id: string) => call<void>(`/api/v1/messages/${encodeURIComponent(id)}`, { method: 'DELETE' })
/** 201 (saved now) and 200 (this client_id was already saved) both give the message. */
export const sendMessage = (id: string, clientId: string, content: string) =>
  call<Message>(`/api/v1/conversations/${encodeURIComponent(id)}/messages`, json({ client_id: clientId, content }))

/** A new group; the creator is its admin. 201 gives the chat. */
export const createGroup = (name: string, userIds: string[], signal?: AbortSignal) => call<Conversation>('/api/v1/conversations', { ...json({ type: 'group', name, user_ids: userIds }), signal })

const patch = (body: unknown): RequestInit => ({ method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
const members = (id: string) => `/api/v1/conversations/${encodeURIComponent(id)}/members`
/** Admin only: name and/or whether new members see older messages. */
export const updateGroup = (id: string, body: { name?: string; history_open?: boolean }) => call<Conversation>(`/api/v1/conversations/${encodeURIComponent(id)}`, patch(body))
/** Admin only: people already in are skipped. */
export const addMembers = (id: string, userIds: string[]) => call<Conversation>(members(id), json({ user_ids: userIds }))
/** Admin only: 409 if no admin would be left. */
export const setRole = (id: string, userId: string, role: 'admin' | 'member') => call<Conversation>(`${members(id)}/${encodeURIComponent(userId)}`, patch({ role }))
/** Leave (your own id) or, as an admin, remove someone. 204 also when they were already gone. */
export const removeMember = (id: string, userId: string) => call<void>(`${members(id)}/${encodeURIComponent(userId)}`, { method: 'DELETE' })

const chat = (id: string) => `/api/v1/conversations/${encodeURIComponent(id)}`
/** Raise your delivered and/or read cursor (they only go up). 403 once you left. */
export const putReceipts = (id: string, body: { delivered_seq?: number; read_seq?: number }) => call<{ delivered_seq: number; read_seq: number }>(`${chat(id)}/receipts`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
/** Tell the chat's other members you are typing (or stopped). A hint: the server may drop it. */
export const postTyping = (id: string, isTyping: boolean) => call<void>(`${chat(id)}/typing`, json({ is_typing: isTyping }))

/** What any signed-in person may see of another: never email or settings. */
export type UserCard = { id: string; username: string; display_name: string; avatar_path: string | null; github_username: string | null; bio: string | null; status: string | null }
export const getUser = (id: string, signal?: AbortSignal) => call<UserCard>(`/api/v1/users/${encodeURIComponent(id)}`, { signal })

/** GET /users/{id}/github: public GitHub numbers. 404 when they have no GitHub login; saved data with stale true when GitHub is busy. */
export type GithubProfile = {
  data: { login: string; html_url: string; created_at: string; followers: number; public_repos: number; contributions_total: number; days: { date: string; count: number }[]; languages: { name: string; percent: number }[] }
  fetched_at: string
  age_seconds: number
  stale: boolean
}
export const getGithubProfile = (id: string, signal?: AbortSignal) => call<GithubProfile>(`/api/v1/users/${encodeURIComponent(id)}/github`, { signal })
