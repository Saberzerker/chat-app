import { useEffect, useRef, useSyncExternalStore } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { getLive, joinChannel, onLive } from './realtime'

/** True while the live connection is up. */
export const useLiveUp = () => useSyncExternalStore(onLive, () => getLive() === 'up')

/** A private channel for as long as `topic` is set and the connection is up (it comes back by itself after a reconnect). */
export function useChannel(topic: string | null, setup: (ch: RealtimeChannel) => void | (() => void)) {
  const up = useLiveUp()
  const latest = useRef(setup)
  useEffect(() => void (latest.current = setup))
  useEffect(() => (topic && up ? joinChannel(topic, (ch) => latest.current(ch)) : undefined), [topic, up])
}
