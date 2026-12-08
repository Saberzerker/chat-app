import { useCallback, useEffect, useRef, useState } from 'react'
import { listConversations, type ListItem, type Message } from '../api/api'
import { applyMessage, mergeList } from '../chats/listState'
import { loadMe, type Me } from '../session/session'
import { createCatchUp } from '../chats/recover'
import { adoptProfileLanguage } from '../setup/setupState'

export type AppData = { status: 'loading' } | { status: 'error' } | { status: 'ready'; me: Me; chats: ListItem[] }

/** The signed-in person's profile and chat list, loaded together, and kept current by live messages. */
export function useAppData() {
  const [data, setData] = useState<AppData>({ status: 'loading' })
  const live = useRef(true)
  const chatsRef = useRef<ListItem[]>([])
  const ready = useRef(false)
  // Chats opened on this screen: the newest seq they had then. Read receipts come in stage 3; until then only this screen knows.
  const seen = useRef(new Map<string, number>())
  const put = useCallback((chats: ListItem[]) => {
    chatsRef.current = chats
    setData((d) => (d.status === 'ready' ? { ...d, chats } : d))
  }, [])

  const catchUp = useRef<ReturnType<typeof createCatchUp> | null>(null)
  useEffect(() => {
    live.current = true
    // The list's catch-up: retried until the server answers, polled while Realtime is down, ended at logout.
    const c = (catchUp.current = createCatchUp(async () => {
      if (!ready.current) return
      const chats = await listConversations()
      if (live.current) put(mergeList(chats, chatsRef.current, seen.current))
    }))
    return () => {
      c.stop()
      live.current = false
    }
  }, [put])
  const fetchAll = useCallback(() => {
    Promise.all([loadMe(), listConversations()]).then(
      ([me, chats]) => {
        if (!live.current) return
        adoptProfileLanguage(me)
        chatsRef.current = chats
        ready.current = true
        setData({ status: 'ready', me, chats })
      },
      () => live.current && setData({ status: 'error' }),
    )
  }, [])
  useEffect(fetchAll, [fetchAll])
  const load = useCallback(() => {
    setData({ status: 'loading' })
    fetchAll()
  }, [fetchAll])

  const reloadChats = useCallback(() => catchUp.current?.run(), [])
  const setMe = useCallback((me: Me) => setData((d) => (d.status === 'ready' ? { ...d, me } : d)), [])

  /** A live message: its chat moves to the top. A chat we do not have yet (someone new wrote first) is fetched. */
  const onMessage = useCallback(
    (m: Message, meId: string, openId: string | null) => {
      const next = applyMessage(chatsRef.current, m, meId, openId)
      if (!next) return reloadChats()
      if (openId === m.conversation_id) seen.current.set(m.conversation_id, m.seq)
      if (next !== chatsRef.current) put(next)
    },
    [put, reloadChats],
  )
  /** The person opened this chat: no unread count on this screen. */
  const markRead = useCallback(
    (id: string) => {
      const c = chatsRef.current.find((x) => x.id === id)
      seen.current.set(id, c?.last_message?.seq ?? 0)
      if (c?.unread_count) put(chatsRef.current.map((x) => (x.id === id ? { ...x, unread_count: 0 } : x)))
    },
    [put],
  )
  return { data, load, reloadChats, setMe, onMessage, markRead }
}
