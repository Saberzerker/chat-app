import { lengthOf, MAX_TEXT } from './messages'

/**
 * Messages written but not yet saved by the server, kept on this device so they survive a reload or a closed tab.
 * Message text only, never a token. The device's storage is not trusted: everything read is checked, and its size
 * and count are capped. One key per message, `chat.unsent.<person>.<client_id>`, so tabs only ever add or remove their
 * own key and never overwrite each other's list. `n` is the order written: it never goes down, and ties (two tabs in
 * the same millisecond) are broken by client_id.
 */
export type Unsent = { clientId: string; chatId: string; content: string; at: number; n: number; failed: boolean; replyTo?: string }

const PREFIX = 'chat.unsent.'
export const MAX_UNSENT = 100
const MAX_RAW = 20_000 // characters of one stored message: 4000 characters of text, even all escaped, fit easily
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const unsentPrefix = (userId: string) => `${PREFIX}${userId}.`
export const unsentKey = (userId: string, clientId: string) => unsentPrefix(userId) + clientId
export const byOrder = (a: Unsent, b: Unsent) => a.n - b.n || (a.clientId < b.clientId ? -1 : 1)

const valid = (e: unknown): e is Unsent => {
  const u = e as Record<string, unknown> | null
  return (
    !!u && typeof u === 'object' &&
    typeof u.clientId === 'string' && UUID.test(u.clientId) &&
    typeof u.chatId === 'string' && UUID.test(u.chatId) &&
    typeof u.content === 'string' && u.content.length <= MAX_TEXT * 2 && /\S/.test(u.content) && lengthOf(u.content) <= MAX_TEXT &&
    typeof u.at === 'number' && Number.isFinite(u.at) &&
    typeof u.n === 'number' && Number.isFinite(u.n) &&
    typeof u.failed === 'boolean' &&
    (u.replyTo === undefined || (typeof u.replyTo === 'string' && UUID.test(u.replyTo)))
  )
}

/** One stored value, or null if it is not a message we wrote. The key decides the id: a value filed under another id is refused. */
export function parseUnsent(raw: string | null, clientId: string): Unsent | null {
  if (!raw || raw.length > MAX_RAW) return null
  try {
    const e = JSON.parse(raw)
    if (!valid(e) || e.clientId !== clientId) return null
    return { clientId: e.clientId, chatId: e.chatId, content: e.content, at: e.at, n: e.n, failed: e.failed, ...(e.replyTo ? { replyTo: e.replyTo } : {}) } // only our own fields
  } catch {
    return null
  }
}

/** This person's stored messages in the order written, at most MAX_UNSENT. null: storage is blocked. */
export function readUnsent(userId: string): Unsent[] | null {
  try {
    const prefix = unsentPrefix(userId)
    const out: Unsent[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (!key?.startsWith(prefix)) continue
      const id = key.slice(prefix.length)
      if (!UUID.test(id)) continue
      const e = parseUnsent(localStorage.getItem(key), id)
      if (e) out.push(e)
    }
    return out.sort(byOrder).slice(0, MAX_UNSENT)
  } catch {
    return null
  }
}

/** False when storage is full or blocked: the caller keeps the message in memory instead. */
export function putUnsent(userId: string, e: Unsent): boolean {
  try {
    localStorage.setItem(unsentKey(userId, e.clientId), JSON.stringify(e))
    return true
  } catch {
    return false
  }
}

export function dropUnsent(userId: string, clientId: string) {
  try {
    localStorage.removeItem(unsentKey(userId, clientId))
  } catch {
    // blocked: nothing to remove
  }
}

/** Sets the failed flag of a message that is still stored (a message another tab deleted stays deleted). */
export function flagUnsent(userId: string, clientId: string, failed: boolean): boolean {
  try {
    const e = parseUnsent(localStorage.getItem(unsentKey(userId, clientId)), clientId)
    return !!e && putUnsent(userId, { ...e, failed })
  } catch {
    return false
  }
}

/** Logging out on purpose: nothing of anyone's stays on this device. */
export function clearAllUnsent() {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX)) localStorage.removeItem(k) // every person's
  } catch {
    // storage blocked: nothing was kept there
  }
}

/** What to do with a failed send. 401 was already refreshed once by authFetch, so it is only worth another try later. */
export const verdict = (status: number): 'retry' | 'failed' =>
  status >= 400 && status < 500 && ![401, 408, 425, 429].includes(status) ? 'failed' : 'retry' // 400, 403, 404, 409 never succeed; 0 (no answer), 5xx, 503 do
