import { useRef, useState } from 'react'
import { ApiError } from '../api/api'
import { closeModal } from '../app/route'
import { t } from '../lang/i18n'
import { Avatar } from '../shared/Avatar'
import { Button } from '../shared/Button'
import { Spinner } from '../shared/icons'
import { LoadAlert } from '../shared/LoadAlert'
import { Modal } from '../shared/Modal'
import { useWide } from '../shared/useMedia'
import { decideJoinRequest, type JoinRequest } from './api'
import { agoSince } from './format'
import { useJoinRequests } from './useJoinRequests'
import './rooms.css'

/** Screens 512 and 513 (admins): approve or decline the people waiting. `repo` is the room's name. */
export function JoinRequests({ id, repo }: { id: string; repo: string }) {
  const wide = useWide()
  const { state, reload, remove } = useJoinRequests(id, true)
  const [busy, setBusy] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const list = useRef<HTMLUListElement>(null)
  const waiting = state.status === 'ok' ? state.items.length : 0

  async function decide(r: JoinRequest, status: 'approved' | 'declined') {
    if (busy) return
    setBusy(r.id)
    setFailed(false)
    try {
      await decideJoinRequest(id, r.id, status)
      remove(r.id)
      list.current?.focus() // the pressed button is about to leave: keep the keyboard inside the dialog
    } catch (e) {
      if (e instanceof ApiError && (e.status === 404 || e.status === 409)) {
        remove(r.id) // another admin got there first, or the person took the request back
        reload()
        list.current?.focus()
      } else setFailed(true)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Modal variant={wide ? 'dialog' : 'sheet'} title={t('joinRequests')} onClose={closeModal}>
      <p className="muted room-note" aria-live="polite">
        <bdi dir="ltr" className="mono">{repo}</bdi> · {t('joinWaiting', { n: waiting })}
      </p>
      {state.status === 'loading' && (
        <p className="nc-loading" role="status">
          <Spinner size={18} />
          {t('loading')}
        </p>
      )}
      {state.status === 'error' && <LoadAlert text={t('joinRequestsLoadFailed')} onRetry={reload} />}
      {failed && <LoadAlert text={t('decideFailed')} />}
      {state.status === 'ok' && (
        <ul ref={list} tabIndex={-1} className="room-list room-requests" aria-label={t('joinRequests')} data-autofocus>
          {state.items.map((r) => (
            <li key={r.id} className="row room-row">
              <Avatar name={r.user.display_name} size={40} className="avatar-other" />
              <span className="room-row-main">
                <span className="room-row-title">
                  <bdi>{r.user.display_name}</bdi>
                </span>
                <span className="room-row-sub">
                  <bdi dir="ltr" className="mono">{r.user.username}</bdi> · {t('joinAsked', { age: agoSince(r.created_at) })}
                </span>
              </span>
              <span className="room-request-actions">
                <Button variant="secondary" size="md" aria-disabled={busy !== null || undefined} aria-label={`${t('decline')} ${r.user.display_name}`} onClick={() => void decide(r, 'declined')}>
                  {t('decline')}
                </Button>
                <Button variant="primary" size="md" aria-disabled={busy !== null || undefined} aria-busy={busy === r.id || undefined} aria-label={`${t('approve')} ${r.user.display_name}`} onClick={() => void decide(r, 'approved')}>
                  {t('approve')}
                </Button>
              </span>
            </li>
          ))}
          {state.items.length === 0 && <li className="muted room-note">{t('noJoinRequests')}</li>}
        </ul>
      )}
      <p className="muted room-note">{t('approvedNote')}</p>
    </Modal>
  )
}
