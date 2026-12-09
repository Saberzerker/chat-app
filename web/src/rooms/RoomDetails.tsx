import { useEffect, useRef, useState } from 'react'
import { useApp } from '../app/context'
import { openModal } from '../app/route'
import { t } from '../lang/i18n'
import type { Conversation } from '../api/api'
import { Avatar } from '../shared/Avatar'
import { Button } from '../shared/Button'
import { DeleteChat, type DeleteKind } from '../chats/DeleteChat'
import { CloseIcon } from '../shared/icons'
import './rooms.css'

/** The room details panel (beside the views on a wide screen, the whole page on a small one): the repo, who is in the room, and (admins) the join requests. */
export function RoomDetails({ room, waiting, onClose }: { room: Conversation; waiting: number; onClose: () => void }) {
  const { me } = useApp()
  const repo = room.repo!
  const name = `${repo.owner}/${repo.name}`
  const admin = room.members.some((m) => m.id === me.id && m.role === 'admin')
  const close = useRef<HTMLButtonElement>(null)
  const [asking, setAsking] = useState<DeleteKind | null>(null)
  useEffect(() => close.current?.focus(), []) // what opened the panel is hidden or gone now
  return (
    <aside className="room-details" aria-label={t('roomDetails')}>
      <header className="chat-head">
        <h2 className="chat-name">{t('roomDetails')}</h2>
        <button ref={close} type="button" aria-label={t('roomDetailsClose')} className="avatar avatar-36 icon-btn" onClick={onClose}>
          <CloseIcon />
        </button>
      </header>
      <div className="room-details-body">
        <div className="room-details-name mono" dir="ltr">{name}</div>
        {admin && (
          <button type="button" className="row room-row" onClick={() => openModal({ kind: 'join-requests', id: room.id, repo: name })}>
            <span className="room-row-title">{t('joinRequests')}</span>
            {waiting > 0 && (
              <span className="badge">
                <span aria-hidden="true">{waiting}</span>
                <span className="visually-hidden">{t('joinRequestsBadge', { n: waiting })}</span>
              </span>
            )}
          </button>
        )}
        <h3 className="room-heading">{t('roomMembersTitle', { n: room.members.length })}</h3>
        <ul className="room-list">
          {room.members.map((m) => (
            <li key={m.id} className="row room-row">
              <Avatar name={m.display_name} size={36} className="avatar-other" />
              <span className="room-row-main">
                <span className="room-row-title">
                  <bdi>{m.display_name}</bdi>
                  {m.id === me.id && ` (${t('roomYou')})`}
                </span>
                {m.role === 'admin' && <span className="room-row-sub">{t('roomAdmin')}</span>}
              </span>
            </li>
          ))}
        </ul>
      </div>
      {room.left_at_seq == null && (
        <div className="gi-foot">
          <Button variant="secondary" size="md" className="gi-leave" onClick={() => setAsking('room-leave')}>
            {t('leaveRoom')}
          </Button>
          {admin && (
            <Button variant="primary" size="md" className="gi-leave btn-danger" onClick={() => setAsking('room-delete')}>
              {t('deleteRoom')}
            </Button>
          )}
        </div>
      )}
      {asking && <DeleteChat id={room.id} kind={asking} repo={name} onClose={() => setAsking(null)} />}
    </aside>
  )
}
