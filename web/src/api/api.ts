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
export type Conversation = { id: string; type: string; members: Member[] }
export type ListItem = { id: string; type: string; other_user: User | null }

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
