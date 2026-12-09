import type { Message } from '../api/api'

/** Messages by seq, no duplicates; for the same seq the newer copy wins. Order is always the server's seq, never a time. Returns the same array when nothing is new. */
export function mergeBySeq(have: Message[], incoming: Message[]): Message[] {
  if (incoming.length === 0) return have
  const last = have.length ? have[have.length - 1].seq : -1
  // The common case, one live message or the next page: it all lies past the end, so there is nothing to sort.
  if (incoming.every((m, i) => m.seq > last && (i === 0 || m.seq > incoming[i - 1].seq))) return [...have, ...incoming]
  const bySeq = new Map(have.map((m) => [m.seq, m]))
  let changed = false
  for (const m of incoming) {
    const old = bySeq.get(m.seq)
    if (old && same(old, m)) continue // the same message again (live, then catch-up): keep the array
    bySeq.set(m.seq, m) // a newer copy of a seq (an edit) wins
    changed = true
  }
  return changed ? [...bySeq.values()].sort((a, b) => a.seq - b.seq) : have
}

const same = (a: Message, b: Message) => (Object.keys(a) as (keyof Message)[]).length === Object.keys(b).length && (Object.keys(a) as (keyof Message)[]).every((k) => a[k] === b[k])

/** A message on its way: shown after the saved ones until the server has it (matched by client_id). */
export type Pending = { clientId: string; content: string; at: number; failed: boolean }

export const settle = (pending: Pending[], saved: Message[]): Pending[] => {
  if (pending.length === 0) return pending
  const ids = new Set(saved.map((m) => m.client_id))
  const left = pending.filter((p) => !ids.has(p.clientId))
  return left.length === pending.length ? pending : left
}

/** A long chat stays light: past this many messages in memory, a reader who is at the bottom keeps only the newest KEEP. */
export const MAX_KEPT = 400
export const KEEP = 100
/** The server's limit, counted in characters (an emoji counts once). */
export const MAX_TEXT = 4000
export const lengthOf = (text: string) => Array.from(text).length

/** Text as it is sent: blank lines at the start and any space at the end go. Indentation of the first line stays. */
export const cleanText = (text: string) => text.replace(/^(?:[^\S\n]*\n)+/, '').trimEnd()

/** The server lets the sender edit for an hour after sending. */
export const EDIT_MS = 60 * 60 * 1000
/** Whole minutes left to edit (rounded up, so "1 min left" until it is really over); 0 when over. */
export const minutesLeft = (createdMs: number, nowMs: number) => Math.max(0, Math.ceil((createdMs + EDIT_MS - nowMs) / 60_000))

/** A name cut to `max` characters with an ellipsis (an emoji counts once), for the composer's placeholder. */
export const ellipsize = (text: string, max: number) => {
  const chars = Array.from(text)
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join('').trimEnd()}…`
}

/** What changed about a message: an edit (content, edited_at) or an erase (deleted_at; no content). A copy of a whole message also fits. */
export type Change = { id: string; content?: string | null; edited_at?: string | null; deleted_at?: string | null }
/** Erased messages leave the list; edited ones get their new text. Messages we do not hold are ignored. Same array when nothing changes. */
export function applyChanges(have: Message[], changes: Change[]): Message[] {
  let out = have
  for (const c of changes) {
    const i = out.findIndex((m) => m.id === c.id)
    if (i < 0) continue
    if (c.deleted_at) out = out.filter((m) => m.id !== c.id)
    else if (typeof c.content === 'string' && (out[i].content !== c.content || out[i].edited_at !== c.edited_at)) out = out.map((m) => (m.id === c.id ? { ...m, content: c.content as string, edited_at: c.edited_at ?? m.edited_at } : m))
  }
  return out
}
