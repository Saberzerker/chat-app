import { useEffect, useRef, useState } from 'react'
import { onJoinRequest, onUp } from '../chats/realtime'
import { listJoinRequests, type JoinRequest } from './api'

type State = { status: 'loading' } | { status: 'error' } | { status: 'ok'; items: JoinRequest[] }

/** The people waiting to join a room (admins only). `on` false: nothing is asked. Follows live: a new request, a decision
 *  by another admin, a withdrawal; and after a reconnect it asks again for what it missed. */
export function useJoinRequests(roomId: string, on: boolean) {
  const [state, setState] = useState<State>({ status: 'loading' })
  const [tries, setTries] = useState(0)
  const ctl = useRef<AbortController | null>(null)
  const reload = () => setTries((n) => n + 1)
  useEffect(() => {
    if (!on) return
    const c = new AbortController()
    ctl.current = c
    listJoinRequests(roomId, c.signal).then(
      (r) => setState({ status: 'ok', items: r.items }),
      () => !c.signal.aborted && setState((p) => (p.status === 'ok' ? p : { status: 'error' })), // a list already shown stays
    )
    return () => c.abort()
  }, [roomId, on, tries])
  useEffect(() => {
    if (!on) return
    const bump = () => setTries((n) => n + 1)
    const off = onJoinRequest((e) => e.conversation_id === roomId && bump())
    const up = onUp(bump)
    return () => (off(), up())
  }, [roomId, on])
  const remove = (id: string) => setState((p) => (p.status === 'ok' ? { status: 'ok', items: p.items.filter((i) => i.id !== id) } : p))
  return { state, reload, remove }
}
