import { useCallback, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react'
import { getMessages, type Message } from '../api/api'
import { chatReducer, initialChat } from './chatState'
import { type Pending, settle } from './messages'
import { enqueue, getUnsent, onSaved, removeUnsent, retryUnsent, subscribeOutbox } from './outbox'
import { onMessage, onUp } from './realtime'

type Run = { loaded: boolean; upEarly: boolean; running: boolean; again: boolean; top: number }
const CATCH_UP_PAGES = 6 // missed more than this many pages: show the newest page instead of fetching every one

/** One open chat: its messages (the newest page first, older on request), live ones, and what is on its way. */
export function useChat(id: string) {
  const [state, dispatch] = useReducer(chatReducer, initialChat)
  const [older, setOlder] = useState<'idle' | 'busy' | 'error'>('idle')
  const [attempt, setAttempt] = useState(0)
  const first = useRef<number | undefined>(undefined)
  const top0 = state.messages[0]?.seq
  useEffect(() => void (first.current = top0), [top0])
  // top: the newest seq held with nothing missing before it. Anything past top + 1 means a message was missed.
  const run = useRef<Run>({ loaded: false, upEarly: false, running: false, again: false, top: 0 })

  /** Everything after `top`, page by page, merged by seq. One run at a time; a call during a run makes it go round again. */
  const catchUp = useCallback(async () => {
    const r = run.current
    if (r.running) return void (r.again = true)
    r.running = true
    try {
      do {
        r.again = false
        for (let pages = 0; ; pages++) {
          if (pages === CATCH_UP_PAGES) {
            const page = await getMessages(id) // too much was missed: show the newest page, older ones load on scroll
            r.top = page.messages.at(-1)?.seq ?? r.top
            dispatch({ t: 'reset', page })
            break
          }
          const p = await getMessages(id, { after: r.top })
          dispatch({ t: 'incoming', messages: p.messages })
          r.top = p.messages.at(-1)?.seq ?? r.top
          if (!p.has_more || p.messages.length === 0) break
        }
      } while (r.again)
    } catch {
      // Offline or busy: the next connection, or the next message that shows a gap, tries again.
    } finally {
      r.running = false
    }
  }, [id])

  /** A message from the server (live, or the answer to our own send). */
  const accept = useCallback(
    (m: Message) => {
      const r = run.current
      if (!r.loaded) return void (r.upEarly = true) // the first page decides what is missing: fetch after it
      if (m.seq > r.top + 1) return void catchUp() // a gap: ask the server rather than show a hole
      dispatch({ t: 'incoming', messages: [m] })
      r.top = Math.max(r.top, m.seq)
    },
    [catchUp],
  )

  useEffect(() => {
    const ctl = new AbortController()
    const r: Run = (run.current = { loaded: false, upEarly: false, running: false, again: false, top: 0 })
    getMessages(id, {}, ctl.signal).then(
      (page) => {
        if (ctl.signal.aborted) return
        r.loaded = true
        r.top = page.messages.at(-1)?.seq ?? 0
        dispatch({ t: 'loaded', page })
        if (r.upEarly) void catchUp() // the connection came up, or something arrived, while we waited
      },
      () => !ctl.signal.aborted && dispatch({ t: 'failed' }),
    )
    return () => ctl.abort()
  }, [id, attempt, catchUp])

  useEffect(() => {
    const offMessage = onMessage((m) => m.conversation_id === id && accept(m))
    const offSaved = onSaved((m) => m.conversation_id === id && accept(m)) // the answer to one of our sends, from this tab or another
    const offUp = onUp(() => (run.current.loaded ? void catchUp() : (run.current.upEarly = true)))
    return () => (offMessage(), offSaved(), offUp())
  }, [id, accept, catchUp])

  const busy = older === 'busy'
  const loadOlder = useCallback(
    /** `beforeApply` runs at the moment the older messages are added: the list notes its scroll position there. */
    async (beforeApply: () => void) => {
      if (first.current === undefined || busy) return
      setOlder('busy')
      try {
        const page = await getMessages(id, { before: first.current })
        beforeApply()
        dispatch({ t: 'older', page })
        setOlder('idle')
      } catch {
        setOlder('error')
      }
    },
    [id, busy],
  )

  // What is on its way: the unsent list kept by outbox.ts, minus anything the server already shows us.
  const unsent = useSyncExternalStore(subscribeOutbox, getUnsent)
  const pending: Pending[] = useMemo(
    () => settle(unsent.filter((u) => u.chatId === id).map((u) => ({ clientId: u.clientId, content: u.content, at: u.at, failed: u.failed })), state.messages),
    [unsent, id, state.messages],
  )

  const retry = () => {
    dispatch({ t: 'loading' })
    setAttempt(attempt + 1)
  }
  return { state, pending, older, loadOlder, send: (content: string) => enqueue(id, content), retryUnsent, deleteUnsent: removeUnsent, retry, trim: () => dispatch({ t: 'trim' }), retryOlder: () => setOlder('idle') }
}
