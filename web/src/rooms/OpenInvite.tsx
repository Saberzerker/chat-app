import { useState } from 'react'
import { closeModal, navigate } from '../app/route'
import { t } from '../lang/i18n'
import { Button } from '../shared/Button'
import { Modal } from '../shared/Modal'
import { useWide } from '../shared/useMedia'
import { chatIdFromLink } from './link'
import './rooms.css'

/** "Open an invite link": paste the link someone sent; it opens that chat (a non-member sees the invitation there). */
export function OpenInvite() {
  const wide = useWide()
  const [text, setText] = useState('')
  const [bad, setBad] = useState(false)

  function open() {
    const id = chatIdFromLink(text)
    if (!id) return setBad(true)
    navigate(`/chats/${id}`) // also closes this dialog
  }

  return (
    <Modal variant={wide ? 'dialog' : 'sheet'} title={t('openInviteLink')} onClose={closeModal}>
      <form
        className="room-form"
        onSubmit={(e) => {
          e.preventDefault()
          open()
        }}
      >
        <p className="room-intro">{t('inviteHelp')}</p>
        <label className="room-field">
          <span className="label">{t('inviteLinkLabel')}</span>
          <input
            data-autofocus
            className="input room-input mono"
            dir="ltr"
            inputMode="url"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            maxLength={2048}
            aria-invalid={bad || undefined}
            aria-describedby={bad ? 'open-invite-error' : undefined}
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              setBad(false)
            }}
          />
        </label>
        <div role="status" className="room-status">
          {bad && (
            <span id="open-invite-error" className="room-bad">
              {t('badInviteLink')}
            </span>
          )}
        </div>
        <div className="room-actions">
          <Button variant="secondary" size="md" onClick={closeModal}>
            {t('cancel')}
          </Button>
          <Button type="submit" variant="primary" size="md">
            {t('openInviteButton')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
