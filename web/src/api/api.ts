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
/** The GitHub repo of a repo room (the conversation's `repo` is set for repo rooms only). */
export type Repo = { owner: string; name: string; owner_verified: boolean }
export type Conversation = { id: string; type: string; members: Member[]; name?: string | null; repo?: Repo | null }
/** A saved text message. `seq` is the order inside its chat; time never decides order. */
export type Message = { id: string; conversation_id: string; sender_id: string; seq: number; client_id: string; kind: string; content: string; created_at: string }
export type ListItem = { id: string; type: string; created_at: string; other_user: User | null; name?: string | null; last_message: Message | null; unread_count: number }
export type MessagePage = { messages: Message[]; has_more: boolean }

export async function call<T>(url: string, init?: RequestInit): Promise<T> {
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
/** GET /github/preview: what a link card shows. kind is repo, pull, issue, tree or blob. */
export type LinkPreview = { data: { kind: string; number: number | null; repo: { full_name: string; description: string | null; language: string | null; stars: number } }; stale: boolean }
export const getLinkPreview = (url: string) => call<LinkPreview>(`/api/v1/github/preview?url=${encodeURIComponent(url)}`)
export const json = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

export const searchUsers = (q: string, signal?: AbortSignal) => call<User[]>(`/api/v1/users?q=${encodeURIComponent(q)}`, { signal })
/** 201 (new) and 200 (already there) both give the chat. */
export const startDirect = (userId: string, signal?: AbortSignal) => call<Conversation>('/api/v1/conversations', { ...json({ type: 'direct', user_id: userId }), signal })
export const getConversation = (id: string, signal?: AbortSignal) => call<Conversation>(`/api/v1/conversations/${encodeURIComponent(id)}`, { signal })
export const listConversations = (signal?: AbortSignal) => call<ListItem[]>('/api/v1/conversations', { signal })
export const patchMe = (body: { display_name?: string; bio?: string; app_language?: string }) =>
  call<Me>('/api/v1/me', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

/** 50 messages, oldest first: the newest ones, or those before / after a seq. has_more says whether more exist in that direction. */
export const getMessages = (id: string, from: { before?: number; after?: number } = {}, signal?: AbortSignal) => {
  const q = from.before !== undefined ? `?before=${from.before}` : from.after !== undefined ? `?after=${from.after}` : ''
  return call<MessagePage>(`/api/v1/conversations/${encodeURIComponent(id)}/messages${q}`, { signal })
}
/** 201 (saved now) and 200 (this client_id was already saved) both give the message. */
export const sendMessage = (id: string, clientId: string, content: string) =>
  call<Message>(`/api/v1/conversations/${encodeURIComponent(id)}/messages`, json({ client_id: clientId, content }))
