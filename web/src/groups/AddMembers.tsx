import { useRef, useState } from 'react'
import { addMembers, ApiError, type Conversation, type User } from '../api/api'
import { closeModal, replaceModal } from '../app/route'
import { remember } from '../chats/people'
import { t } from '../lang/i18n'
import { MemberPicker } from '../newchat/MemberPicker'
import { Button } from '../shared/Button'
import { Spinner } from '../shared/icons'
import { LoadAlert } from '../shared/LoadAlert'
import { Modal } from '../shared/Modal'
import { useWide } from '../shared/useMedia'
import { useApp } from '../app/context'
import { isAdmin } from './isAdmin'

const MAX_MEMBERS = 256
const PER_ADD = 50 // the server takes up to 50 in one go

/** Add members to a group: the New group picker, minus the people already in. */
export function AddMembers({ chat, reload }: { chat: Conversation; reload: () => void }) {
  const wide = useWide()
  const { me } = useApp()
  const admin = isAdmin(chat, me.id)
  const [picked, setPicked] = useState<User[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const pressing = useRef(false)
  const room = Math.max(0, Math.min(PER_ADD, MAX_MEMBERS - chat.members.length))
  const back = () => replaceModal({ kind: 'group-info' })

  async function add() {
    if (pressing.current || !picked.length || !admin) return
    pressing.current = true
    setBusy(true)
    setError(null)
    try {
      await addMembers(chat.id, picked.map((p) => p.id))
      remember(picked)
      reload()
      back()
    } catch (e) {
      const s = e instanceof ApiError ? e.status : 0
      setError(s === 403 ? t('editNotAdmin') : s === 404 ? t('groupUnavailable') : s === 409 ? t('addTooMany') : t('addFailed'))
    } finally {
      pressing.current = false
      setBusy(false)
    }
  }
  return (
    <Modal variant={wide ? 'dialog' : 'sheet'} tall narrow title={t('addMembers')} onClose={closeModal} onBack={back}>
      <MemberPicker picked={picked} onChange={setPicked} max={room} maxNote={t('addMax', { n: room })} exclude={new Set(chat.members.map((m) => m.id))} />
      {!admin && <LoadAlert text={t('editNotAdmin')} />}
      {error && <LoadAlert text={error} />}
      <div className="ng-foot">
        {wide && (
          <>
            <span className="ng-count">{t('pickedCount', { n: picked.length })}</span>
            <Button variant="secondary" size="md" onClick={back}>
              {t('cancel')}
            </Button>
          </>
        )}
        <Button variant="primary" size="md" className="ng-create" disabled={!picked.length || !admin} aria-disabled={busy || undefined} icon={busy && <Spinner />} onClick={() => void add()}>
          {busy ? t('saving') : t('addToGroup')}
        </Button>
      </div>
    </Modal>
  )
}
