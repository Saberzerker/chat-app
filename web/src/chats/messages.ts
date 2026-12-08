import type { Message } from '../api/api'

/** Messages by seq, no duplicates. Order is always the server's seq, never a time. Returns the same array when nothing is new. */
export function mergeBySeq(have: Message[], incoming: Message[]): Message[] {
  if (incoming.length === 0) return have
  const last = have.length ? have[have.length - 1].seq : -1
  // The common case, one live message or the next page: it all lies past the end, so there is nothing to sort.
  if (incoming.every((m, i) => m.seq > last && (i === 0 || m.seq > incoming[i - 1].seq))) return [...have, ...incoming]
  const bySeq = new Map(have.map((m) => [m.seq, m]))
  const size = bySeq.size
  for (const m of incoming) bySeq.set(m.seq, m)
  if (bySeq.size === size) return have
  return [...bySeq.values()].sort((a, b) => a.seq - b.seq)
}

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
