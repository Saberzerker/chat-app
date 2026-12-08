import { useEffect, useId, useRef, useState } from 'react'
import { ApiError, createGroup, type User } from '../api/api'
import { useApp } from '../app/context'
import { closeModal, navigate } from '../app/route'
import { remember } from '../chats/people'
import { t } from '../lang/i18n'
import { Avatar } from '../shared/Avatar'
import { Button } from '../shared/Button'
import { CloseIcon, SearchIcon, Spinner } from '../shared/icons'
import { LoadAlert } from '../shared/LoadAlert'
import { Modal } from '../shared/Modal'
import { useWide } from '../shared/useMedia'
import { SEARCH_MAX, useUserSearch } from './useUserSearch'

const MAX_PICKED = 50 // the server takes up to 50 others in one go
const NAME_MAX = 100
type Create = { status: 'idle' } | { status: 'busy' } | { status: 'error'; kind: 'gone' | 'failed' }

/** Screens 301 and 302: pick people, then name the group. A dialog on desktop, a sheet on phones. Photo and description wait for S4-13. */
export function NewGroup() {
  const wide = useWide()
  const { me, chats, reloadChats } = useApp()
  const [step, setStep] = useState<'pick' | 'name'>('pick')
  const [text, setText] = useState('')
  const [picked, setPicked] = useState<User[]>([])
  const [name, setName] = useState('')
  const [create, setCreate] = useState<Create>({ status: 'idle' })
  const search = useUserSearch(text)
  const listId = useId()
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

  const isPicked = (id: string) => picked.some((p) => p.id === id)
  const toggle = (u: User) => setPicked((p) => (p.some((x) => x.id === u.id) ? p.filter((x) => x.id !== u.id) : p.length < MAX_PICKED ? [...p, u] : p))
  /** The pressed button goes away with its chip: the keyboard moves to a neighbour, or the search box after the last one. */
  function removeChip(u: User, button: HTMLElement) {
    const li = button.closest('li')
    const next = (li?.nextElementSibling ?? li?.previousElementSibling)?.querySelector('button')
    ;(next ?? searchBox.current)?.focus()
    toggle(u)
  }
  const full = picked.length >= MAX_PICKED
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

  // Nothing typed: the people of the 1-1 chats, already here. Someone with none gets the server's suggestions.
  const friends = search.query === '' ? chats.flatMap((c) => c.other_user ?? []) : []
  const status = friends.length ? 'ok' : search.status
  const items = friends.length ? friends : search.items.filter((u) => u.id !== me.id)
  return (
    <Modal variant={wide ? 'dialog' : 'sheet'} tall narrow title={t('newGroup')} onClose={closeModal} onBack={step === 'name' ? goBack : undefined}>
      {step === 'pick' ? (
        <>
          {picked.length > 0 && (
            <ul className="ng-chips" aria-label={t('pickedCount', { n: picked.length })}>
              {picked.map((u) => (
                <li key={u.id} className="ng-chip">
                  <Avatar name={u.display_name} size={28} className="avatar-other" />
                  <bdi className="ng-chip-name">{u.display_name}</bdi>
                  <button type="button" aria-label={t('removeNamed', { name: u.display_name })} className="ng-chip-x" onClick={(e) => removeChip(u, e.currentTarget)}>
                    <CloseIcon size={12} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <label className="nc-search">
            <SearchIcon size={16} />
            <span className="visually-hidden">{t('searchPeople')}</span>
            <input ref={searchBox} data-autofocus className="input nc-input" placeholder={t('searchPeople')} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={SEARCH_MAX} value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <div role="status" className="visually-hidden">
            {status === 'ok' ? t('resultsCount', { n: items.length }) : ''}
          </div>
          <div className="nc-results" aria-busy={status === 'loading'}>
            {status === 'error' && <LoadAlert text={t('searchFailed')} onRetry={() => (searchBox.current?.focus(), search.retry())} />}
            {status === 'loading' && items.length === 0 && (
              <p className="nc-loading">
                <Spinner size={16} />
                {t('searching')}
              </p>
            )}
            {status === 'ok' && items.length === 0 && <p className="nc-loading">{search.query === '' ? t('noOneYet') : t('noMatchTitle', { query: search.query })}</p>}
            {status !== 'error' && items.length > 0 && (
              <>
                <h3 className="nc-heading">{friends.length ? t('peopleYouChatWith') : search.query === '' ? t('suggestions') : t('searchResults')}</h3>
                <ul id={listId} aria-label={t('searchResults')} className={status === 'ok' ? 'nc-list' : 'nc-list is-stale'}>
                  {items.map((u) => {
                    const on = isPicked(u.id)
                    return (
                      <li key={u.id}>
                        <label className="row nc-row ng-row">
                          <input type="checkbox" className="visually-hidden" checked={on} disabled={!on && full} onChange={() => toggle(u)} />
                          <Avatar name={u.display_name} size={wide ? 38 : 42} className="avatar-other" />
                          <span className="nc-who">
                            <bdi className="nc-name">{u.display_name}</bdi>
                            <bdi className="nc-user mono">{u.username}</bdi>
                          </span>
                          <span className={on ? 'ng-check is-on' : 'ng-check'} aria-hidden="true">
                            {on && <CheckIcon />}
                          </span>
                        </label>
                      </li>
                    )
                  })}
                </ul>
              </>
            )}
          </div>
          <p role="status" className={full ? 'muted ng-note' : 'visually-hidden'}>
            {full ? t('groupMax', { n: MAX_PICKED }) : ''}
          </p>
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
            {[{ id: me.id, display_name: t('you') }, ...picked].map((u) => (
              <li key={u.id} className="ng-person">
                <Avatar name={u.id === me.id ? me.display_name : u.display_name} size={40} className={u.id === me.id ? '' : 'avatar-other'} />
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

const CheckIcon = () => (
  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 12l4 4 10-10" />
  </svg>
)
