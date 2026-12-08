import { useRef, useState } from 'react'
import { ApiError, createFolder, setInFolder, type ListItem } from '../api/api'
import { chatName } from '../chats/people'
import { t } from '../lang/i18n'
import { Avatar } from '../shared/Avatar'
import { Button } from '../shared/Button'
import { Modal } from '../shared/Modal'
import { useWide } from '../shared/useMedia'
import { CheckIcon } from './icons'

const NAME_MAX = 30 // the server refuses longer

/** Screen 402: a name and the chats to put in. A dialog on desktop, a sheet on phones. Chats come from the main list (archived ones are not offered). */
export function NewFolder({ chats, onClose, onDone }: { chats: ListItem[]; onClose: () => void; onDone: (folderId: string) => void }) {
  const wide = useWide()
  const [name, setName] = useState('')
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [state, setState] = useState<'idle' | 'busy' | 'many' | 'failed' | 'partial'>('idle')
  const made = useRef<string | null>(null) // a retry after a partial failure must not make a second folder
  const trimmed = name.trim()

  async function create() {
    if (!trimmed || state === 'busy') return
    setState('busy')
    try {
      made.current ??= (await createFolder(trimmed)).id
      const id = made.current
      const results = await Promise.allSettled([...picked].map((c) => setInFolder(id, c, true)))
      if (results.some((r) => r.status === 'rejected')) return setState('partial')
      onDone(id)
    } catch (e) {
      setState(e instanceof ApiError && e.status === 409 ? 'many' : 'failed')
    }
  }
  const toggle = (id: string) =>
    setPicked((p) => {
      const n = new Set(p)
      if (!n.delete(id)) n.add(id)
      return n
    })

  return (
    <Modal variant={wide ? 'dialog' : 'sheet'} tall title={t('newFolder')} onClose={onClose}>
      <form
        className="nf-form"
        onSubmit={(e) => {
          e.preventDefault()
          void create()
        }}
      >
        <label className="nf-name">
          <span className="nf-label">{t('folderName')}</span>
          <input data-autofocus className="input nf-input" maxLength={NAME_MAX} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <fieldset className="nf-chats">
          <legend className="nf-label">{t('folderChats')}</legend>
          <ul className="nf-list">
            {chats.map((c) => {
              const who = chatName(c)
              const on = picked.has(c.id)
              return (
                <li key={c.id}>
                  <label className="row nf-row">
                    <input type="checkbox" className="visually-hidden" checked={on} onChange={() => toggle(c.id)} />
                    <Avatar name={who} size={38} group={c.type === 'group'} className="avatar-other" />
                    <bdi className="nf-who">{who}</bdi>
                    <span aria-hidden="true" className={on ? 'nf-box is-on' : 'nf-box'}>
                      {on && <CheckIcon />}
                    </span>
                  </label>
                </li>
              )
            })}
          </ul>
        </fieldset>
        <div role="alert" className="nf-error">
          {state === 'many' ? t('folderTooMany') : state === 'failed' ? t('folderFailed') : state === 'partial' ? t('folderPartial') : ''}
        </div>
        <div className="nf-actions">
          {wide && (
            <Button variant="secondary" size="md" onClick={onClose}>
              {t('cancel')}
            </Button>
          )}
          <Button variant="primary" size="md" type="submit" busy={state === 'busy'} disabled={!trimmed}>
            {t('createFolder')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
