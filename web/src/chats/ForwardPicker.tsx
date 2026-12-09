import { useRef, useState } from 'react'
import { ApiError, forwardMessage, type ListItem, type Message } from '../api/api'
import { CheckIcon } from '../folders/icons'
import { t } from '../lang/i18n'
import { Avatar } from '../shared/Avatar'
import { Button } from '../shared/Button'
import { SearchIcon } from '../shared/icons'
import { Modal } from '../shared/Modal'
import { useWide } from '../shared/useMedia'
import { chatName } from './people'
import { previewOf } from './RowParts'

export const MAX_FORWARD = 5

/** Screen 413: the message, a search box, up to 5 chats, Forward. A dialog on desktop, a sheet on phones. Archived chats are not offered. */
export function ForwardPicker({ message, chats, onClose, onDone }: { message: Message; chats: ListItem[]; onClose: () => void; onDone: () => void }) {
  const wide = useWide()
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState<readonly string[]>([])
  const [state, setState] = useState<'idle' | 'busy' | 'failed' | 'gone' | 'refused'>('idle')
  const ids = useRef(new Map<string, string>()) // one client_id per chat for as long as the picker is open: a retry saves nothing twice
  const shown = chats.filter((c) => chatName(c).toLowerCase().includes(q.trim().toLowerCase()))
  const full = picked.length >= MAX_FORWARD

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length < MAX_FORWARD ? [...p, id] : p))
  async function send() {
    if (!picked.length || state === 'busy') return
    setState('busy')
    try {
      await forwardMessage(message.id, picked.map((c) => ({ conversation_id: c, client_id: ids.current.get(c) ?? (ids.current.set(c, crypto.randomUUID()), ids.current.get(c)!) })))
      onDone()
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 0
      setState(status === 410 || status === 404 ? 'gone' : status === 403 ? 'refused' : 'failed')
    }
  }

  return (
    <Modal variant={wide ? 'dialog' : 'sheet'} tall title={t('forwardTo')} onClose={onClose}>
      <form
        className="nf-form"
        onSubmit={(e) => {
          e.preventDefault()
          void send()
        }}
      >
        <p className="fwd-preview">
          <bdi>{previewOf(message)}</bdi>
        </p>
        <label className="nc-search">
          <SearchIcon size={16} />
          <span className="visually-hidden">{t('forwardSearch')}</span>
          <input data-autofocus className="nc-input" type="search" autoComplete="off" placeholder={t('forwardSearch')} value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <fieldset className="nf-chats">
          <legend className="visually-hidden">{t('forwardTo')}</legend>
          <ul className="nf-list">
            {shown.map((c) => {
              const who = chatName(c)
              const on = picked.includes(c.id)
              return (
                <li key={c.id}>
                  <label className="row nf-row">
                    <input type="checkbox" className="visually-hidden" checked={on} disabled={!on && full} onChange={() => toggle(c.id)} />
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
          {shown.length === 0 && <p className="fwd-none">{t('forwardNoChats')}</p>}
        </fieldset>
        <div role="alert" className="nf-error">
          {state === 'failed' ? t('forwardFailed') : state === 'gone' ? t('forwardGone') : state === 'refused' ? t('forwardRefused') : ''}
        </div>
        <div className="nf-actions">
          <span className="fwd-count" role="status">
            {t('forwardCount', { n: picked.length, max: MAX_FORWARD })}
          </span>
          {wide && (
            <Button variant="secondary" size="md" onClick={onClose}>
              {t('cancel')}
            </Button>
          )}
          <Button variant="primary" size="md" type="submit" busy={state === 'busy'} disabled={picked.length === 0}>
            {t('forward')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
