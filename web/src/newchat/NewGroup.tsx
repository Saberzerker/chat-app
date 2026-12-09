import { useEffect, useRef, useState } from 'react'
import { ApiError, createGroup, type User } from '../api/api'
import { useApp } from '../app/context'
import { closeModal, navigate } from '../app/route'
import { remember } from '../chats/people'
import { t } from '../lang/i18n'
import { Avatar } from '../shared/Avatar'
import { Button } from '../shared/Button'
import { Spinner } from '../shared/icons'
import { LoadAlert } from '../shared/LoadAlert'
import { Modal } from '../shared/Modal'
import { useWide } from '../shared/useMedia'
import { MemberPicker } from './MemberPicker'

const MAX_PICKED = 50 // the server takes up to 50 others in one go
const NAME_MAX = 100
type Create = { status: 'idle' } | { status: 'busy' } | { status: 'error'; kind: 'gone' | 'failed' }

/** Screens 301 and 302: pick people, then name the group. A dialog on desktop, a sheet on phones. Photo and description wait for S4-13. */
export function NewGroup() {
  const wide = useWide()
  const { me, reloadChats } = useApp()
  const [step, setStep] = useState<'pick' | 'name'>('pick')
  const [picked, setPicked] = useState<User[]>([])
  const [name, setName] = useState('')
  const [create, setCreate] = useState<Create>({ status: 'idle' })
  const nameBox = useRef<HTMLInputElement>(null)
  const searchBox = useRef<HTMLInputElement>(null)
  const pressing = useRef(false) // pressing twice must not make two groups
  const ctl = useRef<AbortController | null>(null)
  const first = useRef(true)
  useEffect(() => () => ctl.current?.abort(), [])
  useEffect(() => {
    if (first.current) return void (first.current = false)
    ;(step === 'name' ? nameBox : searchBox).current?.focus()
  }, [step])

  const goBack = () => (setCreate({ status: 'idle' }), setStep('pick'))
  const title = name.trim()
  const busy = create.status === 'busy'

  async function submit() {
    if (pressing.current || !title) return
    pressing.current = true
    setCreate({ status: 'busy' })
    ctl.current = new AbortController()
    try {
      const chat = await createGroup(title, picked.map((p) => p.id), ctl.current.signal)
      remember(picked)
      reloadChats()
      navigate(`/chats/${encodeURIComponent(chat.id)}`) // also closes this dialog
    } catch (e) {
      if (ctl.current.signal.aborted) return
      setCreate({ status: 'error', kind: e instanceof ApiError && e.status === 404 ? 'gone' : 'failed' })
    } finally {
      pressing.current = false
    }
  }

  return (
    <Modal variant={wide ? 'dialog' : 'sheet'} tall narrow title={t('newGroup')} onClose={closeModal} onBack={step === 'name' ? goBack : undefined}>
      {step === 'pick' ? (
        <>
          <MemberPicker picked={picked} onChange={setPicked} max={MAX_PICKED} maxNote={t('groupMax', { n: MAX_PICKED })} boxRef={searchBox} />
          <div className="ng-foot">
            {wide && (
              <>
                <span className="ng-count">{t('pickedCount', { n: picked.length })}</span>
                <Button variant="secondary" size="md" onClick={closeModal}>
                  {t('cancel')}
                </Button>
              </>
            )}
            <Button variant="primary" size="md" className="ng-create" disabled={picked.length === 0} onClick={() => setStep('name')}>
              {wide || picked.length === 0 ? t('continue') : t('continueSelected', { n: picked.length })}
            </Button>
          </div>
        </>
      ) : (
        <form
          className="ng-name"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <label className="ng-field">
            <span className="ng-label">{t('groupName')}</span>
            <input ref={nameBox} data-autofocus className="input field-input ng-input" maxLength={NAME_MAX} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <h3 className="nc-heading">{t('groupMembers', { n: picked.length + 1 })}</h3>
          <ul className="ng-people">
            {[{ id: me.id, display_name: t('you'), avatar_path: me.avatar_path }, ...picked].map((u) => (
              <li key={u.id} className="ng-person">
                <Avatar name={u.id === me.id ? me.display_name : u.display_name} src={u.avatar_path} size={40} className={u.id === me.id ? '' : 'avatar-other'} />
                <bdi className="ng-person-name">{u.display_name}</bdi>
              </li>
            ))}
          </ul>
          {create.status === 'error' && <LoadAlert text={create.kind === 'gone' ? t('groupUnavailable') : t('groupFailed')} />}
          <div className="ng-foot ng-foot--end">
            {wide && (
              <Button variant="secondary" size="md" onClick={goBack}>
                {t('backLabel')}
              </Button>
            )}
            {/* not `busy`: a disabled button drops the keyboard focus out of the dialog. A second press is ignored by submit(). */}
            <Button variant="primary" size="md" type="submit" className="ng-create" disabled={!title} aria-disabled={busy || undefined} icon={busy && <Spinner />}>
              {busy ? t('creating') : t('createGroup')}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  )
}

