import { useCallback, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react'
import { deleteMessage, editMessage, getChanges, getMessages, type Message } from '../api/api'
import { chatReducer, initialChat } from './chatState'
import { type Pending, settle } from './messages'
import { enqueue, getUnsent, onSaved, removeUnsent, retryUnsent, subscribeOutbox } from './outbox'
import { onChange, onMessage, onUp } from './realtime'
import { createCatchUp } from './recover'

type Run = { loaded: boolean; upEarly: boolean; top: number; change: number; catchUp: ReturnType<typeof createCatchUp> | null }
const CATCH_UP_PAGES = 6 // missed more than this many pages: show the newest page instead of fetching every one
const newRun = (): Run => ({ loaded: false, upEarly: false, top: 0, change: 0, catchUp: null })

/** One open chat: its messages (the newest page first, older on request), live ones, and what is on its way. */
export function useChat(id: string) {
  const [state, dispatch] = useReducer(chatReducer, initialChat)
  const [older, setOlder] = useState<'idle' | 'busy' | 'error'>('idle')
  const [attempt, setAttempt] = useState(0)
  const [detached, setDetached] = useState(false) // showing a window around a search result: newer messages are not added until "Latest"
  const away = useRef(false)
  const first = useRef<number | undefined>(undefined)
  const top0 = state.messages[0]?.seq
  useEffect(() => void (first.current = top0), [top0])
  // top: the newest seq held with nothing missing before it. Anything past top + 1 means a message was missed.
  const run = useRef<Run>(newRun())

  /** Everything after `top`, page by page, merged by seq. Throws when the server cannot be reached; createCatchUp retries it. */
  const fetchMissed = useCallback(async () => {
    const r = run.current
    if (!r.loaded || away.current) return
    for (let pages = 0; ; pages++) {
      if (pages === CATCH_UP_PAGES) {
        const page = await getMessages(id) // too much was missed: show the newest page, older ones load on scroll
        r.top = page.messages.at(-1)?.seq ?? r.top
        dispatch({ t: 'reset', page })
        r.change = page.change_seq ?? r.change
        return
      }
      const p = await getMessages(id, { after: r.top })
      dispatch({ t: 'incoming', messages: p.messages })
      r.top = p.messages.at(-1)?.seq ?? r.top
      if (!p.has_more || p.messages.length === 0) break
    }
    // Edits and erasures of what we hold: events are only hints, so the stored counter moves only with this answer.
    for (let more = true; more; ) {
      const c = await getChanges(id, r.change)
      dispatch({ t: 'changes', changes: c.messages })
      r.change = c.change_seq
      more = c.has_more
    }
  }, [id])
  const catchUp = useCallback(() => run.current.catchUp?.run(), [])

  /** A message from the server (live, or the answer to our own send). */
  const accept = useCallback(
    (m: Message) => {
      const r = run.current
      if (away.current) return
      if (!r.loaded) return void (r.upEarly = true) // the first page decides what is missing: fetch after it
      if (m.seq > r.top + 1) return void catchUp() // a gap: ask the server rather than show a hole
      dispatch({ t: 'incoming', messages: [m] })
      r.top = Math.max(r.top, m.seq)
      // A live message carries only ids: ask once for the copy with its quote and "forwarded from" filled in.
      if ((m.reply_to_id && m.reply_to === undefined) || (m.forwarded_from_user_id && m.forwarded_from === undefined))
        getMessages(id, { after: m.seq - 1 }).then((p) => dispatch({ t: 'incoming', messages: p.messages.filter((x) => x.seq === m.seq) }), () => {})
    },
    [catchUp, id],
  )

  useEffect(() => {
    const ctl = new AbortController()
    const r: Run = (run.current = newRun())
    r.catchUp = createCatchUp(fetchMissed) // retries until it works, polls while Realtime is down; ends with this chat
    getMessages(id, {}, ctl.signal).then(
      (page) => {
        if (ctl.signal.aborted) return
        r.loaded = true
        r.top = page.messages.at(-1)?.seq ?? 0
        r.change = page.change_seq ?? 0
        dispatch({ t: 'loaded', page })
        if (r.upEarly) void catchUp() // the connection came up, or something arrived, while we waited
      },
      () => !ctl.signal.aborted && dispatch({ t: 'failed' }),
    )
    return () => (ctl.abort(), r.catchUp?.stop())
  }, [id, attempt, catchUp, fetchMissed])

  useEffect(() => {
    const offMessage = onMessage((m) => m.conversation_id === id && accept(m))
    const offSaved = onSaved((m) => m.conversation_id === id && accept(m)) // the answer to one of our sends, from this tab or another
    const offChange = onChange((c) => c.conversation_id === id && dispatch({ t: 'changes', changes: [c] }))
    const offUp = onUp(() => (run.current.loaded ? void catchUp() : (run.current.upEarly = true)))
    return () => (offMessage(), offSaved(), offChange(), offUp())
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
  /** Throws ApiError when the server refuses (409: the hour is over). The change also arrives live; applying it twice is harmless. */
  const edit = async (messageId: string, content: string) => dispatch({ t: 'changes', changes: [await editMessage(messageId, content)] })
  const remove = async (messageId: string) => {
    await deleteMessage(messageId)
    dispatch({ t: 'changes', changes: [{ id: messageId, deleted_at: new Date().toISOString() }] })
  }
  /** Show the messages around `seq` (a search result). False if the server could not be asked. Already loaded: nothing to fetch. */
  const jump = useCallback(
    async (seq: number) => {
      if (state.messages.some((m) => m.seq === seq)) return true
      try {
        const page = await getMessages(id, { around: seq })
        run.current.top = page.messages.at(-1)?.seq ?? run.current.top
        away.current = !!page.has_more_after
        setDetached(away.current)
        dispatch({ t: 'reset', page })
        return true
      } catch {
        return false
      }
    },
    [id, state.messages],
  )
  /** Back to the newest page and live messages again. */
  const latest = () => {
    away.current = false
    setDetached(false)
    retry()
  }
  return { state, pending, accept, older, loadOlder, edit, remove, send: (content: string, replyTo?: string) => enqueue(id, content, replyTo), retryUnsent, deleteUnsent: removeUnsent, retry, trim: () => dispatch({ t: 'trim' }), detached, jump, latest, retryOlder: () => setOlder('idle') }
}
