import { useCallback, useEffect, useRef, useState } from 'react'
import { postTyping } from '../api/api'
import { useChannel } from './useChannel'

const SEND_EVERY = 2000 // first keystroke at once, then at most this often while typing
const CLEAR_AFTER = 3000 // no news for this long: they stopped (also when their connection died)

/** Who is typing in this chat now (not me), from the server's relay on chat:{id}. `id` null: not listening. */
export function useTypers(id: string | null, meId: string): string[] {
  const [typers, setTypers] = useState<string[]>([])
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const drop = useCallback((user: string) => {
    clearTimeout(timers.current.get(user))
    timers.current.delete(user)
    setTypers((t) => (t.includes(user) ? t.filter((x) => x !== user) : t))
  }, [])
  useEffect(() => {
    const all = timers.current
    return () => (all.forEach(clearTimeout), all.clear(), setTypers([])) // another chat
  }, [id])
  useChannel(id && `chat:${id}`, (ch) => {
    ch.on('broadcast', { event: 'typing' }, ({ payload: p }) => {
      if (p?.conversation_id !== id || typeof p.user_id !== 'string' || p.user_id === meId) return
      if (!p.is_typing) return drop(p.user_id)
      clearTimeout(timers.current.get(p.user_id))
      timers.current.set(p.user_id, setTimeout(() => drop(p.user_id), CLEAR_AFTER))
      setTypers((t) => (t.includes(p.user_id) ? t : [...t, p.user_id]))
    })
    ch.subscribe()
  })
  return typers
}

/** `ping` on every keystroke tells the chat you are typing (throttled); `stop` says you are not. Both are hints: a failed call is ignored. */
export function useTypingSender(id: string, enabled: boolean) {
  const st = useRef({ at: 0, on: false, idle: undefined as ReturnType<typeof setTimeout> | undefined })
  const send = (on: boolean) => void postTyping(id, on).catch(() => {})
  const stop = useCallback(() => {
    const s = st.current
    clearTimeout(s.idle)
    if (s.on) {
      s.on = false
      void postTyping(id, false).catch(() => {})
    }
  }, [id])
  const ping = () => {
    const s = st.current
    if (!enabled) return
    if (!s.on || Date.now() - s.at >= SEND_EVERY) {
      s.at = Date.now()
      s.on = true
      send(true)
    }
    clearTimeout(s.idle)
    s.idle = setTimeout(stop, CLEAR_AFTER)
  }
  useEffect(() => stop, [stop]) // leaving the chat
  return { ping, stop }
}
