import { useRef, useState, type PointerEvent } from 'react'
import type { Folder, ListItem } from '../api/api'
import { useApp } from '../app/context'
import { chatIdOf, useRoute } from '../app/route'
import { badge, t, useLanguage } from '../lang/i18n'
import { Avatar } from '../shared/Avatar'
import { Link } from '../shared/Link'
import { ChatMenu, isMuted } from '../folders/ChatMenu'
import { BellOffIcon, MoreIcon } from '../folders/icons'
import { rowTime } from './format'
import { chatName, isKnown, nameOf } from './people'
import { systemText } from './system'

/** The chat list (screen 13): who, the newest message, when, and how many are unread. The list arrives newest first. */
export function ChatRows({ wide, items, own = [], archived = false, onChanged }: { wide: boolean; items?: ListItem[]; own?: Folder[]; archived?: boolean; onChanged: () => void }) {
  const { chats: all, me, reloadChats } = useApp()
  const chats = items ?? all
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const menuChat = chats.find((c) => c.id === menuFor)
  const open = chatIdOf(useRoute().path)
  useLanguage() // times and "Yesterday" follow the language
  // The row menu also opens on right-click, the Menu key, Android's long press (all "contextmenu") and a finger held still for 500 ms (iOS sends no contextmenu).
  const press = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null)
  const held = useRef(false) // the press opened the menu: the click that follows must not open the chat
  const unpress = () => (press.current && clearTimeout(press.current.timer), (press.current = null))
  const onDown = (e: PointerEvent, id: string) => {
    held.current = false
    if (e.pointerType === 'mouse') return
    press.current = { x: e.clientX, y: e.clientY, timer: setTimeout(() => ((press.current = null), (held.current = true), setMenuFor(id)), 500) }
  }
  const onMove = (e: PointerEvent) => press.current && Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > 10 && unpress()
  return (
    <ul className="chat-rows">
      {chats.map((c) => (
        <li
          key={c.id}
          className="chat-item"
          onContextMenu={(e) => (e.preventDefault(), unpress(), setMenuFor(c.id))}
          onPointerDown={(e) => onDown(e, c.id)}
          onPointerMove={onMove}
          onPointerUp={unpress}
          onPointerCancel={unpress}
          onClickCapture={(e) => held.current && (e.preventDefault(), e.stopPropagation(), (held.current = false))}
        >
          <ChatRow archived={archived} chat={c} meId={me.id} current={c.id === open} size={wide ? 38 : 40} />
          <button type="button" className="chat-more" aria-haspopup="menu" aria-label={t('chatOptions', { name: chatName(c) })} onClick={() => setMenuFor(c.id)}>
            <MoreIcon />
          </button>
        </li>
      ))}
      {menuChat && (
        <ChatMenu
          chat={archived ? { ...menuChat, archived_at: menuChat.archived_at ?? 'archived' } : menuChat}
          name={chatName(menuChat)}
          own={own}
          onClose={() => setMenuFor(null)}
          onChanged={() => {
            reloadChats()
            onChanged()
          }}
        />
      )}
    </ul>
  )
}

function ChatRow({ chat, meId, current, size, archived }: { archived: boolean; chat: ListItem; meId: string; current: boolean; size: 38 | 40 }) {
  const group = chat.type === 'group'
  const name = chat.name || chat.other_user?.display_name || t('someone')
  const last = chat.last_message?.kind === 'text' ? chat.last_message : null
  const line = chat.last_message?.kind === 'system' ? systemText(chat.last_message, meId) : null
  const unread = chat.unread_count
  return (
    <Link to={`/${archived ? 'archived' : 'chats'}/${encodeURIComponent(chat.id)}`} className="row chat-link" aria-current={current ? 'page' : undefined}>
      <Avatar name={name} src={group ? null : chat.other_user?.avatar_path} size={size} group={group} className="avatar-other" />
      <span className="chat-main">
        <span className="chat-line">
          <bdi className="chat-link-name">{name}</bdi>
          {chat.last_message && <time className={unread ? 'chat-time is-unread' : 'chat-time'} dateTime={chat.last_message.created_at}>{rowTime(new Date(chat.last_message.created_at))}</time>}
        </span>
        <span className="chat-line">
          <span className="chat-preview" dir="auto">
            {!chat.last_message ? (
              t('noMessagesYet')
            ) : last ? (
              <>
                {last.sender_id === meId ? `${t('youPrefix')} ` : group && isKnown(last.sender_id) ? `${nameOf(last.sender_id)}: ` : ''}
                <bdi>{last.content}</bdi>
              </>
            ) : line ? (
              <bdi>{line}</bdi>
            ) : null}
          </span>
          {isMuted(chat) && (
            <span className="chat-muted" role="img" aria-label={t('mutedLabel')}>
              <BellOffIcon size={14} />
            </span>
          )}
          {unread > 0 && (
            <span className="badge">
              <span aria-hidden="true">{badge(unread)}</span>
              <span className="visually-hidden">{t('unreadMessages', { n: unread })}</span>
            </span>
          )}
        </span>
      </span>
    </Link>
  )
}
