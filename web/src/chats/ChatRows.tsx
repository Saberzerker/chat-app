import type { ListItem } from '../api/api'
import { useApp } from '../app/context'
import { chatIdOf, useRoute } from '../app/route'
import { badge, t, useLanguage } from '../lang/i18n'
import { Avatar } from '../shared/Avatar'
import { Link } from '../shared/Link'
import { rowTime } from './format'
import { isKnown, nameOf } from './people'
import { systemText } from './system'

/** The chat list (screen 13): who, the newest message, when, and how many are unread. The list arrives newest first. */
export function ChatRows({ wide }: { wide: boolean }) {
  const { chats, me } = useApp()
  const open = chatIdOf(useRoute().path)
  useLanguage() // times and "Yesterday" follow the language
  return (
    <ul className="chat-rows">
      {chats.map((c) => (
        <li key={c.id}>
          <ChatRow chat={c} meId={me.id} current={c.id === open} size={wide ? 38 : 40} />
        </li>
      ))}
    </ul>
  )
}

function ChatRow({ chat, meId, current, size }: { chat: ListItem; meId: string; current: boolean; size: 38 | 40 }) {
  const group = chat.type === 'group'
  const name = (group ? chat.name : chat.other_user?.display_name) || t('someone')
  const last = chat.last_message?.kind === 'text' ? chat.last_message : null
  const line = chat.last_message?.kind === 'system' ? systemText(chat.last_message, meId) : null
  const unread = chat.unread_count
  return (
    <Link to={`/chats/${encodeURIComponent(chat.id)}`} className="row chat-link" aria-current={current ? 'page' : undefined}>
      <Avatar name={name} src={group ? null : chat.other_user?.avatar_path} size={size} group={group} className="avatar-other" />
      <span className="chat-main">
        <span className="chat-line">
          <bdi className="chat-link-name">{name}</bdi>
          {chat.last_message && <time className={unread ? 'chat-time is-unread' : 'chat-time'} dateTime={chat.last_message.created_at}>{rowTime(new Date(chat.last_message.created_at))}</time>}
        </span>
        <span className="chat-line">
          <span className="chat-preview">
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
