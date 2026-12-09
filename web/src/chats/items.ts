import type { Attachment, Message } from '../api/api'
import { clock, dayLabel, sameDay, sameMinute } from './format'
import type { Pending } from './messages'

export type RowState = 'sending' | 'failed'
type Entry = { key: string; content: string; mine: boolean; who: string; at: Date; state?: RowState; clientId?: string; system?: true; files?: Attachment[] }
export type Item =
  | { key: string; day: string }
  | { key: string; system: string }
  | { key: string; content: string; mine: boolean; gap: boolean; time: string | null; sender: string | null; state?: RowState; clientId?: string; files?: Attachment[] }

/**
 * Messages and pending ones in order, with a date separator when the day changes and one time under each run in a minute.
 * A run is one sender in a row; in a group (`named`) the first message of someone else's run carries their name.
 * A system message of a group is a line of its own (`system` decides its text, null hides it).
 */
export function buildItems(messages: Message[], pending: Pending[], meId: string, named = false, system: (m: Message) => string | null = () => null, nameOf: (id: string) => string = (id) => id): Item[] {
  const entries: Entry[] = [
    ...messages.flatMap((m): Entry[] => {
      const at = new Date(m.created_at)
      if (m.kind === 'system') {
        const text = system(m)
        return text === null ? [] : [{ key: `m${m.seq}`, content: text, mine: false, who: '', at, system: true }]
      }
      return m.kind === 'text' || m.kind === 'media' ? [{ key: `m${m.seq}`, content: m.content ?? '', mine: m.sender_id === meId, who: m.sender_id, at, files: m.kind === 'media' ? (m.attachments ?? []) : undefined }] : []
    }),
    ...pending.map((p) => ({ key: `p${p.clientId}`, content: p.content, mine: true, who: meId, at: new Date(p.at), clientId: p.clientId, state: p.failed ? ('failed' as const) : ('sending' as const) })),
  ]
  const items: Item[] = []
  entries.forEach((e, i) => {
    const prev = entries[i - 1]
    const next = entries[i + 1]
    const newDay = !prev || !sameDay(prev.at, e.at)
    if (newDay) items.push({ key: `d${e.key}`, day: dayLabel(e.at) })
    if (e.system) return void items.push({ key: e.key, system: e.content })
    const gap = newDay || prev.who !== e.who || !!prev.system
    const endOfRun = !next || next.who !== e.who || !sameDay(next.at, e.at) || !sameMinute(next.at, e.at) || next.state !== undefined
    items.push({ key: e.key, content: e.content, mine: e.mine, gap, time: !e.state && endOfRun ? clock(e.at) : null, sender: named && !e.mine && gap ? nameOf(e.who) : null, state: e.state, clientId: e.clientId, files: e.files })
  })
  return items
}
