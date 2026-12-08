import { useEffect, useRef } from 'react'
import type { Message } from '../api/api'
import { connectLive, onMessage, onUp } from './realtime'

/**
 * Keeps the connection open while this person is in the app, and feeds the chat list. It closes at logout, or when the
 * person changes (the page restarts then). `meId` null: not signed in yet.
 */
export function useLive(meId: string | null, openId: string | null, onNew: (m: Message, meId: string, openId: string | null) => void, reload: () => void) {
  const latest = useRef({ openId, onNew, reload })
  useEffect(() => void (latest.current = { openId, onNew, reload }))
  useEffect(() => {
    if (!meId) return
    const close = connectLive(meId)
    const offMessage = onMessage((m) => latest.current.onNew(m, meId, latest.current.openId))
    const offUp = onUp(() => latest.current.reload()) // after every (re)connect: what the list missed meanwhile
    return () => (offMessage(), offUp(), close())
  }, [meId])
}
