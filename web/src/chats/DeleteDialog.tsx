import { useRef, useState } from 'react'
import { ApiError } from '../api/api'
import { t } from '../lang/i18n'
import { Button } from '../shared/Button'
import { LoadAlert } from '../shared/LoadAlert'
import { Modal } from '../shared/Modal'

/** Screen 309: deleting always asks first, and removes the message for everyone. */
export function DeleteDialog({ content, onDelete, onClose }: { content: string; onDelete: () => Promise<void>; onClose: () => void }) {
  const [failed, setFailed] = useState(false)
  const pressing = useRef(false)
  async function go() {
    if (pressing.current) return
    pressing.current = true
    setFailed(false)
    try {
      await onDelete()
      onClose()
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return onClose() // already gone
      setFailed(true)
    } finally {
      pressing.current = false
    }
  }
  return (
    <Modal variant="small" title={t('deleteTitle')} onClose={onClose}>
      <p className="del-preview" dir="auto">
        {content}
      </p>
      <p className="soon-text">{t('deleteBody')}</p>
      {failed && <LoadAlert text={t('deleteFailed')} />}
      <div className="gi-confirm">
        <Button variant="secondary" size="md" data-autofocus onClick={onClose}>
          {t('keepMessage')}
        </Button>
        <Button variant="primary" size="md" className="btn-danger" onClick={() => void go()}>
          {t('deleteMessage')}
        </Button>
      </div>
    </Modal>
  )
}
