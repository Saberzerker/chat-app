import { useState } from 'react'
import { closeModal, navigate } from '../app/route'
import { t } from '../lang/i18n'
import { Button } from '../shared/Button'
import { Modal } from '../shared/Modal'
import { useWide } from '../shared/useMedia'
import { inviteLinkFor } from './link'
import './rooms.css'

/** Screen 504: the room is ready; copy or share its link. The link never expires and an admin approves each person. */
export function InviteLink({ id, name }: { id: string; name: string }) {
  const wide = useWide()
  const link = inviteLinkFor(id)
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle')
  const canShare = typeof navigator.share === 'function'

  async function copyIt() {
    try {
      await navigator.clipboard.writeText(link)
      setCopy('copied')
    } catch {
      setCopy('failed') // the link sits in a selectable box: the person can copy it by hand
    }
  }
  const share = () => navigator.share({ url: link, title: name }).catch(() => {}) // closing the share sheet is not an error

  return (
    <Modal variant={wide ? 'dialog' : 'sheet'} title={t('inviteTitle')} onClose={closeModal}>
      <div className="room-ready">
        <div className="room-ready-title">{t('roomReady', { name })}</div>
        <div className="label">{t('youAreAdmin')}</div>
      </div>
      <label className="room-field">
        <span className="label">{t('inviteLinkLabel')}</span>
        <span className="room-link">
          <input className="input room-input mono" dir="ltr" readOnly value={link} onFocus={(e) => e.target.select()} />
          <Button variant="secondary" size="md" data-autofocus onClick={() => void copyIt()}>
            {copy === 'copied' ? t('linkCopied') : t('copyLink')}
          </Button>
        </span>
      </label>
      <div role="status" className="room-status">
        {copy === 'copied' && <span className="room-ok">{t('linkCopied')}</span>}
        {copy === 'failed' && <span className="room-bad">{t('copyLinkFailed')}</span>}
      </div>
      <p className="room-intro">{t('inviteNote')}</p>
      <div className="room-actions">
        {canShare && (
          <Button variant="secondary" size="md" onClick={() => void share()}>
            {t('shareLink')}
          </Button>
        )}
        <Button variant="primary" size="md" onClick={() => navigate(`/chats/${encodeURIComponent(id)}`)}>
          {t('done')}
        </Button>
      </div>
    </Modal>
  )
}
