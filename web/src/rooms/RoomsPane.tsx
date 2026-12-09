import type { ListItem } from '../api/api'
import { useApp } from '../app/context'
import { ProfileMenu } from '../app/ProfileMenu'
import { chatIdOf, openModal, useRoute } from '../app/route'
import { nameOf, isKnown } from '../chats/people'
import { systemText } from '../chats/system'
import { badge, t, useLanguage } from '../lang/i18n'
import { RepoIcon } from '../shared/icons'
import { Link } from '../shared/Link'
import './rooms.css'

/** The Repo rooms page's list column (screen 505, left pane): the person's repo rooms and New room. */
export function RoomsPane({ wide }: { wide: boolean }) {
  const { me, chats } = useApp()
  const rooms = chats.filter((c) => c.type === 'repo')
  const open = chatIdOf(useRoute().path)
  useLanguage()
  return (
    <section aria-label={t('repoRooms')} className="chats-pane">
      <div className="chats-head">
        {!wide && <ProfileMenu me={me} placement="down" className="avatar-btn avatar-btn--phone" />}
        <h1 className="chats-title" tabIndex={-1} data-focus-home>
          {t('repoRooms')}
        </h1>
        <button type="button" aria-haspopup="dialog" className="chip btn-primary new-btn" onClick={() => openModal({ kind: 'new-repo-room' })}>
          {t('newRoom')}
        </button>
      </div>
      {rooms.length === 0 ? (
        <div className="empty-filter">
          <h2 className="empty-filter-title">{t('noRoomsTitle')}</h2>
          <p className="muted">{t('noRoomsBody')}</p>
        </div>
      ) : (
        <ul className="chat-rows">
          {rooms.map((r) => (
            <li key={r.id} className="chat-item">
              <Link to={`/rooms/${encodeURIComponent(r.id)}`} className="row chat-link" aria-current={r.id === open ? 'page' : undefined}>
                <span className="room-row-icon" aria-hidden="true">
                  <RepoIcon size={20} />
                </span>
                <span className="chat-main">
                  <bdi dir="ltr" className="chat-link-name room-row-name">
                    {r.name}
                  </bdi>
                  <span className="chat-preview">{preview(r, me.id)}</span>
                </span>
                {r.unread_count > 0 && (
                  <span className="badge">
                    <span aria-hidden="true">{badge(r.unread_count)}</span>
                    <span className="visually-hidden">{t('unreadMessages', { n: r.unread_count })}</span>
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** The newest message, as the chat list shows it. */
function preview(r: ListItem, meId: string) {
  const m = r.last_message
  if (!m) return t('noMessagesYet')
  if (m.kind === 'system') return systemText(m, meId)
  if (m.kind !== 'text') return null
  const who = m.sender_id === meId ? `${t('youPrefix')} ` : isKnown(m.sender_id) ? `${nameOf(m.sender_id)}: ` : ''
  return (
    <>
      {who}
      <bdi>{m.content}</bdi>
    </>
  )
}
