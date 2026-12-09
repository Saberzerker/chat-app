import { useCallback, useEffect, useRef, useState } from 'react'
import { getConversation, listConversations, type ListItem, type Message } from '../api/api'
import { applyChange, applyMessage, mergeList } from '../chats/listState'
import { isKnown, remember } from '../chats/people'
import { deliverUnread, markDelivered } from '../chats/receipts'
import type { Change } from '../chats/messages'
import type { ChatEvent, OwnReceipt } from '../chats/realtime'
import { chatIdOf, getRoute, inArchive, inRooms, navigate } from './route'
import { loadMe, type Me } from '../session/session'
import { createCatchUp } from '../chats/recover'
import { adoptProfileLanguage } from '../setup/setupState'

// Group and writer pairs already asked for: a writer who has left is in no member list, so asking again would never help.
const asked = new Set<string>()

/** The list names only the other person of a 1-1. For a group's newest line (who wrote it), fetch the members of the few groups whose writer we do not know yet. */
export async function learnGroups(chats: ListItem[]) {
  const key = (c: ListItem) => `${c.id} ${c.last_message?.sender_id}`
  const todo = chats.filter((c) => c.type !== 'direct' && c.last_message && !isKnown(c.last_message.sender_id) && !asked.has(key(c))).slice(0, 10)
  const got = await Promise.allSettled(todo.map((c) => getConversation(c.id)))
  got.forEach((g, i) => {
    if (g.status !== 'fulfilled') return // no answer: asked again next time
    asked.add(key(todo[i]))
    remember(g.value.members)
  })
  return got.length > 0
}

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
      remember(chats.flatMap((c) => c.other_user ?? []))
      if (live.current) put(mergeList(chats, chatsRef.current, seen.current))
      deliverUnread(chats)
      if ((await learnGroups(chats)) && live.current) put([...chatsRef.current]) // new array: the rows read the names again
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
        remember(chats.flatMap((c) => c.other_user ?? []))
        adoptProfileLanguage(me)
        chatsRef.current = chats
        ready.current = true
        deliverUnread(chats)
        setData({ status: 'ready', me, chats })
        void learnGroups(chats).then((any) => (any && live.current ? put([...chatsRef.current]) : undefined))
      },
      () => live.current && setData({ status: 'error' }),
    )
  }, [put])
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
      if (m.sender_id !== meId) markDelivered(m.conversation_id, m.seq) // it reached this device
      const next = applyMessage(chatsRef.current, m, meId, openId)
      if (!next) return reloadChats()
      if (openId === m.conversation_id) seen.current.set(m.conversation_id, m.seq)
      if (next !== chatsRef.current) put(next)
      if (m.kind === 'system') reloadChats() // a rename or a new member changes the row itself
    },
    [put, reloadChats],
  )
  /** A message was edited or erased: the row's preview follows when it was the last one (an erase then asks for the message before it). */
  const onEdit = useCallback(
    (c: Change & { conversation_id: string }) => {
      const next = applyChange(chatsRef.current, c)
      if (next === chatsRef.current) return
      put(next)
      if (c.deleted_at) reloadChats()
    },
    [put, reloadChats],
  )
  /** My cursors moved on some device (this one or another): the server's unread count for that chat. Not for the open chat, which this screen keeps at 0 until the reader scrolls. */
  const onReceipt = useCallback(
    (r: OwnReceipt, openId: string | null) => {
      if (r.conversation_id === openId || typeof r.unread_count !== 'number') return
      const c = chatsRef.current.find((x) => x.id === r.conversation_id)
      if (c && c.unread_count !== r.unread_count) put(chatsRef.current.map((x) => (x === c ? { ...x, unread_count: r.unread_count } : x)))
    },
    [put],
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
  /** A chat deleted for me: off the list at once, and its page closes. A 1-1 comes back with the next message (onMessage fetches the list for a chat it does not have). */
  const dropChat = useCallback(
    (id: string) => {
      const path = getRoute().path
      if (chatIdOf(path) === id) navigate(inRooms(path) ? '/rooms' : inArchive(path) ? '/archived' : '/')
      if (chatsRef.current.some((c) => c.id === id)) put(chatsRef.current.filter((c) => c.id !== id))
      reloadChats() // a list fetch already on its way may still hold it: ask again after it
    },
    [put, reloadChats],
  )
  /** chat.updated: hidden (deleted on one of my devices) and deleted (a repo room, for everyone) take the chat away; left changes the row. */
  const onChat = useCallback(
    (e: ChatEvent) => {
      if (e.reason === 'hidden' || e.reason === 'deleted') dropChat(e.conversation_id)
      else if (e.reason === 'left') reloadChats()
    },
    [dropChat, reloadChats],
  )
  return { data, load, reloadChats, setMe, onMessage, onReceipt, onEdit, onChat, markRead, dropChat }
}
