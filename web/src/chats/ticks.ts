import type { Member } from '../api/api'

export type Tick = 'sent' | 'delivered' | 'read'
/** What one other member has reached; `joinedAt` is when they came in (a message sent before that never waits for them). */
export type Cursor = { delivered: number; read: number; joinedAt: number }

/**
 * The tick of my message: the same rule as the server's ReceiptService.status. Every other member who had joined before it
 * was sent must have passed it; nobody counting means "sent".
 */
export function tickOf(sentAt: number, seq: number, others: Cursor[]): Tick {
  let any = false
  let delivered = true
  let read = true
  for (const c of others) {
    if (sentAt <= c.joinedAt) continue
    any = true
    delivered &&= c.delivered >= seq
    read &&= c.read >= seq
  }
  return !any || !delivered ? 'sent' : read ? 'read' : 'delivered'
}

/** The other members' cursors: the member list, raised by any newer live ones (cursors only go up). */
export function cursorsOf(members: Member[], meId: string, live: ReadonlyMap<string, { delivered: number; read: number }>): Cursor[] {
  return members
    .filter((m) => m.id !== meId)
    .map((m) => {
      const l = live.get(m.id)
      return { delivered: Math.max(m.delivered_seq ?? 0, l?.delivered ?? 0), read: Math.max(m.read_seq ?? 0, l?.read ?? 0), joinedAt: m.joined_at ? Date.parse(m.joined_at) : 0 }
    })
}
