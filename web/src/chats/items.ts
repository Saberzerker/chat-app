import type { Message } from '../api/api'
import { clock, dayLabel, sameDay, sameMinute } from './format'
import type { Pending } from './messages'

export type RowState = 'sending' | 'failed'
type Entry = { key: string; content: string; mine: boolean; at: Date; state?: RowState; clientId?: string }
export type Item = { key: string; day: string } | { key: string; content: string; mine: boolean; gap: boolean; time: string | null; state?: RowState; clientId?: string }

/** Messages and pending ones in order, with a date separator when the day changes and one time under each run in a minute. */
export function buildItems(messages: Message[], pending: Pending[], meId: string): Item[] {
  const entries: Entry[] = [
    ...messages.filter((m) => m.kind === 'text').map((m) => ({ key: `m${m.seq}`, content: m.content, mine: m.sender_id === meId, at: new Date(m.created_at) })),
    ...pending.map((p) => ({ key: `p${p.clientId}`, content: p.content, mine: true, at: new Date(p.at), clientId: p.clientId, state: p.failed ? ('failed' as const) : ('sending' as const) })),
  ]
  const items: Item[] = []
  entries.forEach((e, i) => {
    const prev = entries[i - 1]
    const next = entries[i + 1]
    const newDay = !prev || !sameDay(prev.at, e.at)
    if (newDay) items.push({ key: `d${e.key}`, day: dayLabel(e.at) })
    const endOfRun = !next || next.mine !== e.mine || !sameDay(next.at, e.at) || !sameMinute(next.at, e.at) || next.state !== undefined
    items.push({ key: e.key, content: e.content, mine: e.mine, gap: newDay || prev.mine !== e.mine, time: !e.state && endOfRun ? clock(e.at) : null, state: e.state, clientId: e.clientId })
  })
  return items
}

