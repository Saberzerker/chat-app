import { useEffect, useRef } from 'react'
import type { Message } from '../api/api'
import type { Change } from './messages'
import { useOwnPresence } from './presence'
import { connectLive, onChange, onChatUpdated, onMessage, onOwnReceipt, onUp, type ChatEvent, type OwnReceipt } from './realtime'
import { resetReceipts } from './receipts'

/**
 * Keeps the connection open while this person is in the app, and feeds the chat list. It closes at logout, or when the
 * person changes (the page restarts then). `meId` null: not signed in yet.
 */
export function useLive(meId: string | null, openId: string | null, onNew: (m: Message, meId: string, openId: string | null) => void, reload: () => void, onReceipt: (r: OwnReceipt, openId: string | null) => void, onEdit: (c: Change & { conversation_id: string }) => void, onChat: (e: ChatEvent) => void) {
  const latest = useRef({ openId, onNew, reload, onReceipt, onEdit, onChat })
  useEffect(() => void (latest.current = { openId, onNew, reload, onReceipt, onEdit, onChat }))
  useOwnPresence(meId)
  useEffect(() => {
    if (!meId) return
    const close = connectLive(meId)
    const offMessage = onMessage((m) => latest.current.onNew(m, meId, latest.current.openId))
    const offChange = onChange((c) => latest.current.onEdit(c))
    const offUp = onUp(() => latest.current.reload()) // after every (re)connect: what the list missed meanwhile
    const offReceipt = onOwnReceipt((r) => latest.current.onReceipt(r, latest.current.openId))
    const offChat = onChatUpdated((e) => latest.current.onChat(e))
    return () => (offMessage(), offChange(), offUp(), offReceipt(), offChat(), close(), resetReceipts())
  }, [meId])
}
