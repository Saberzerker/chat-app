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

type Seen = ReadonlyMap<string, { delivered: number; read: number }>
/** Live cursors raised to at least these (cursors only go up); the same map when nothing rises. */
export function raiseSeen(seen: Seen, got: { id: string; delivered: number; read: number }[]): Seen {
  let out: Map<string, { delivered: number; read: number }> | null = null
  for (const g of got) {
    const o = (out ?? seen).get(g.id)
    if (o && o.delivered >= g.delivered && o.read >= g.read) continue
    out ??= new Map(seen)
    out.set(g.id, { delivered: Math.max(o?.delivered ?? 0, g.delivered), read: Math.max(o?.read ?? 0, g.read) })
  }
  return out ?? seen
}
