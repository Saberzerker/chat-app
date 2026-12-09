import type { Attachment, Message, Quote } from '../api/api'
import { clock, dayLabel, sameDay, sameMinute } from './format'
import type { Upload } from '../attach/uploadsState'
import type { Pending } from './messages'

export type RowState = 'sending' | 'failed'
type Forwarded = NonNullable<Message['forwarded_from']>
/** Who sent a saved message and what it answers or forwards; absent on messages still on their way. */
type Saved = { id: string; quote?: Quote | null; forwarded?: Forwarded | null; root: string | null }
type Entry = { key: string; content: string; mine: boolean; who: string; at: Date; state?: RowState; clientId?: string; system?: true; files?: Attachment[]; saved?: Saved; notice?: { root: string; by: string }; upload?: Upload }
export type Item =
  | { key: string; day: string }
  | { key: string; system: string }
  | { key: string; notice: string; root: string }
  | { key: string; content: string; mine: boolean; gap: boolean; time: string | null; sender: string | null; state?: RowState; clientId?: string; files?: Attachment[]; saved?: Saved; upload?: Upload }

/** Depth 2 and more: a reply to a reply. These live in the thread, not in the chat. */
export const inThread = (m: Pick<Message, 'reply_to_id' | 'thread_root_id'>) => !!m.thread_root_id && m.reply_to_id !== m.thread_root_id

/**
 * Messages and pending ones in order, with a date separator when the day changes and one time under each run in a minute.
 * A run is one sender in a row; in a group (`named`) the first message of someone else's run carries their name.
 * A system message of a group is a line of its own (`system` decides its text, null hides it).
 * Files still going up come last, after the pending text; one whose saved message (same client_id) is already here is not shown twice.
 */
export function buildItems(messages: Message[], pending: Pending[], meId: string, named = false, system: (m: Message) => string | null = () => null, nameOf: (id: string) => string = (id) => id, uploads: Upload[] = []): Item[] {
  const entries: Entry[] = [
    ...messages.flatMap((m): Entry[] => {
      const at = new Date(m.created_at)
      if (m.kind === 'system') {
        const text = system(m)
        return text === null ? [] : [{ key: `m${m.seq}`, content: text, mine: false, who: '', at, system: true }]
      }
      if (m.kind !== 'text' && m.kind !== 'media') return []
      const mine = m.sender_id === meId
      // A thread reply from someone else is a notice at the bottom of the chat; your own is already on your screen in the thread.
      if (inThread(m)) return mine ? [] : [{ key: `m${m.seq}`, content: '', mine, who: '', at, notice: { root: m.thread_root_id!, by: m.sender_id } }]
      return [{ key: `m${m.seq}`, content: m.content ?? '', mine, who: m.sender_id, at, files: m.kind === 'media' ? (m.attachments ?? []) : undefined, saved: { id: m.id, quote: m.reply_to, forwarded: m.forwarded_from, root: m.thread_root_id ?? null } }]
    }),
    ...pending.map((p) => ({ key: `p${p.clientId}`, content: p.content, mine: true, who: meId, at: new Date(p.at), clientId: p.clientId, state: p.failed ? ('failed' as const) : ('sending' as const) })),
    ...uploads
      .filter((u) => !messages.some((m) => m.client_id === u.id))
      .map((u) => ({ key: `u${u.id}`, content: '', mine: true, who: meId, at: new Date(u.at), state: u.failed ? ('failed' as const) : ('sending' as const), upload: u })),
  ]
  const items: Item[] = []
  entries.forEach((e, i) => {
    const prev = entries[i - 1]
    const next = entries[i + 1]
    const newDay = !prev || !sameDay(prev.at, e.at)
    if (newDay) items.push({ key: `d${e.key}`, day: dayLabel(e.at) })
    if (e.system) return void items.push({ key: e.key, system: e.content })
    if (e.notice) {
      const last = items.at(-1)
      if (last && 'notice' in last && last.root === e.notice.root) items.pop() // one notice per thread in a row: the newest
      return void items.push({ key: e.key, notice: nameOf(e.notice.by), root: e.notice.root })
    }
    const gap = newDay || prev.who !== e.who || !!prev.system || !!prev.notice
    const endOfRun = !next || next.who !== e.who || !sameDay(next.at, e.at) || !sameMinute(next.at, e.at) || next.state !== undefined
    items.push({ key: e.key, content: e.content, mine: e.mine, gap, time: !e.state && endOfRun ? clock(e.at) : null, sender: named && !e.mine && gap ? nameOf(e.who) : null, state: e.state, clientId: e.clientId, files: e.files, saved: e.saved, upload: e.upload })
  })
  return items
}
