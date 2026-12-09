import { useEffect, useState } from 'react'
import { joinChannel } from './realtime'
import { useChannel, useLiveUp } from './useChannel'

export type Status = 'online' | 'away' | 'offline'
const IDLE = 5 * 60_000
const MAX_WATCHED = 50 // bigger groups show no online count: one channel each, and the connection allows 100

/** Online if any device is online, else away if any is away, else offline (the design doc's multi-device rule). */
export function statusOf(state: Record<string, { status?: string }[]>): Status {
  const all = Object.values(state).flat().map((m) => m.status)
  return all.includes('online') ? 'online' : all.includes('away') ? 'away' : 'offline'
}

/** Shows me as online on presence:{my id} while the app is open, and away after 5 quiet minutes. Only the owner may track it. */
export function useOwnPresence(meId: string | null) {
  useChannel(meId && `presence:${meId}`, (ch) => {
    let status: Status = 'online'
    let last = Date.now()
    const set = (s: Status) => s !== status && ((status = s), void ch.track({ status }))
    const active = () => ((last = Date.now()), set('online'))
    const timer = setInterval(() => Date.now() - last > IDLE && set('away'), 30_000)
    const events = ['pointerdown', 'keydown', 'visibilitychange'] as const
    events.forEach((e) => addEventListener(e, active, { passive: true }))
    ch.on('presence', { event: 'sync' }, () => {}) // a presence listener is what turns presence on for this channel
    ch.subscribe((s) => s === 'SUBSCRIBED' && void ch.track({ status })) // again after every reconnect
    return () => (clearInterval(timer), events.forEach((e) => removeEventListener(e, active)))
  })
}

/** The status of each person (once heard). Ask for at most MAX_WATCHED people; an empty list watches nobody. */
export function useStatuses(ids: string[]): ReadonlyMap<string, Status> {
  const [map, setMap] = useState<ReadonlyMap<string, Status>>(new Map())
  const up = useLiveUp()
  const key = ids.length > MAX_WATCHED ? '' : ids.join(',')
  useEffect(() => {
    if (!up || !key) return
    const offs = key.split(',').map((id) =>
      joinChannel(`presence:${id}`, (ch) => {
        const update = () => setMap((m) => new Map(m).set(id, statusOf(ch.presenceState())))
        // someone arriving or leaving after we joined does not always come as a sync: listen to all three
        ch.on('presence', { event: 'sync' }, update)
        ch.on('presence', { event: 'join' }, update)
        ch.on('presence', { event: 'leave' }, update)
        ch.subscribe()
      }),
    )
    return () => offs.forEach((off) => off())
  }, [up, key])
  return map
}
