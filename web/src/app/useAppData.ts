import { useCallback, useEffect, useRef, useState } from 'react'
import { listConversations, type ListItem } from '../api/api'
import { loadMe, type Me } from '../session/session'
import { adoptProfileLanguage } from '../setup/setupState'

export type AppData = { status: 'loading' } | { status: 'error' } | { status: 'ready'; me: Me; chats: ListItem[] }

/** The signed-in person's profile and chat list, loaded together. */
export function useAppData() {
  const [data, setData] = useState<AppData>({ status: 'loading' })
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => void (live.current = false)
  }, [])

  const fetchAll = useCallback(() => {
    Promise.all([loadMe(), listConversations()]).then(
      ([me, chats]) => {
        if (!live.current) return
        adoptProfileLanguage(me)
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

  const reloadChats = useCallback(() => {
    listConversations().then(
      (chats) => live.current && setData((d) => (d.status === 'ready' ? { ...d, chats } : d)),
      () => {}, // the old list stays
    )
  }, [])
  const setMe = useCallback((me: Me) => setData((d) => (d.status === 'ready' ? { ...d, me } : d)), [])
  return { data, load, reloadChats, setMe }
}
