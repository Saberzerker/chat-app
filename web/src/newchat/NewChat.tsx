import { useEffect, useId, useRef, useState } from 'react'
import { ApiError, startDirect, type User } from '../api/api'
import { useApp } from '../app/context'
import { closeModal, navigate } from '../app/route'
import { APP_NAME } from '../app-name'
import { rich, t } from '../lang/i18n'
import { Avatar } from '../shared/Avatar'
import { Button } from '../shared/Button'
import { AlertIcon, CloseIcon, NoResultsIcon, SearchIcon, Spinner } from '../shared/icons'
import { Modal } from '../shared/Modal'
import { useWide } from '../shared/useMedia'
import { SEARCH_MAX, useUserSearch } from './useUserSearch'

type Start = { status: 'idle' } | { status: 'busy'; id: string } | { status: 'error'; user: User; kind: 'gone' | 'failed' }

/** Screens 10 and 11: find a person and open a chat with them. A dialog on desktop, a draggable sheet on phones. */
export function NewChat() {
  const wide = useWide()
  const { reloadChats } = useApp()
  const [text, setText] = useState('')
  const search = useUserSearch(text)
  const [picked, setPicked] = useState<{ items: User[]; i: number }>({ items: [], i: 0 }) // the highlight belongs to one list of results
  const [start, setStart] = useState<Start>({ status: 'idle' })
  const input = useRef<HTMLInputElement>(null)
  const pressing = useRef(false) // pressing twice must not start two requests
  const ctl = useRef<AbortController | null>(null)
  const listId = useId()
  useEffect(() => () => ctl.current?.abort(), []) // closing the dialog drops a request in flight

  const items = search.items
  const at = picked.items === items ? Math.min(picked.i, Math.max(0, items.length - 1)) : 0
  const setActive = (i: number) => setPicked({ items, i })
  const showList = search.status !== 'error' && items.length > 0

  async function begin(user: User) {
    if (pressing.current) return
    pressing.current = true
    setStart({ status: 'busy', id: user.id })
    ctl.current = new AbortController()
    try {
      const chat = await startDirect(user.id, ctl.current.signal)
      reloadChats()
      navigate(`/chats/${encodeURIComponent(chat.id)}`) // also closes this dialog
    } catch (e) {
      if (ctl.current.signal.aborted) return
      setStart({ status: 'error', user, kind: e instanceof ApiError && e.status === 404 ? 'gone' : 'failed' })
    } finally {
      pressing.current = false
    }
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!items.length) return
      e.preventDefault()
      setActive(Math.min(items.length - 1, Math.max(0, at + (e.key === 'ArrowDown' ? 1 : -1))))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      // Only a row that answers the text in the box: never a leftover from an older search.
      if (search.fresh && items[at]) void begin(items[at])
    }
  }

  const empty = search.query === ''
  const status =
    search.status === 'error'
      ? t('searchFailed')
      : search.fresh
        ? items.length
          ? t('resultsCount', { n: items.length })
          : empty
            ? t('noOneYet')
            : t('noMatchTitle', { query: search.query })
        : ''

  return (
    <Modal variant={wide ? 'dialog' : 'sheet'} tall title={t('newChat')} onClose={closeModal}>
      <label className="nc-search">
        <SearchIcon size={16} />
        <span className="visually-hidden">{t('searchLabel')}</span>
        <input
          ref={input}
          data-autofocus
          className="input nc-input"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList ? `${listId}-${at}` : undefined}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          maxLength={SEARCH_MAX}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
        />
        {text && (
          <button
            type="button"
            aria-label={t('clear')}
            className="avatar avatar-28 icon-btn nc-clear"
            onClick={() => {
              setText('')
              input.current?.focus()
            }}
          >
            <CloseIcon size={14} />
          </button>
        )}
      </label>
      <div role="status" className="visually-hidden">
        {status}
      </div>

      <div className="nc-results" aria-busy={search.status === 'loading'}>
        {search.status === 'error' && (
          <div className="nc-note" role="alert">
            <AlertIcon />
            <div className="nc-note-text">
              <strong>{t('searchFailed')}</strong>
              <span className="muted">{t('searchFailedHelp')}</span>
              <Button variant="secondary" size="md" className="nc-btn" onClick={search.retry}>
                {t('retry')}
              </Button>
            </div>
          </div>
        )}
        {search.status === 'loading' && items.length === 0 && (
          <p className="nc-loading">
            <Spinner size={16} />
            {t('searching')}
          </p>
        )}
        {search.fresh && items.length === 0 && (
          <div className="nc-empty">
            <span className="nc-empty-icon">
              <NoResultsIcon size={26} />
            </span>
            <h3 className="nc-empty-title">{empty ? t('noOneYet') : rich('noMatchTitle', { query: <bdi className="mono">{search.query}</bdi> })}</h3>
            <p className="muted">{empty ? t('noOneYetHelp') : t('noMatchHelp')}</p>
          </div>
        )}
        {showList && (
          <>
            <h3 className="nc-heading">{empty ? t('suggestions') : t('onApp', { app: APP_NAME })}</h3>
            <ul id={listId} role="listbox" aria-label={t('searchResults')} className={search.fresh ? 'nc-list' : 'nc-list is-stale'}>
              {items.map((u, i) => (
                <li
                  key={u.id}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === at}
                  aria-disabled={start.status === 'busy' || undefined}
                  title={u.display_name}
                  className={i === at ? 'row nc-row is-active' : 'row nc-row'}
                  onMouseMove={() => i !== at && setActive(i)}
                  onClick={() => void begin(u)}
                >
                  <Avatar name={u.display_name} size={wide ? 38 : 42} className="avatar-other" />
                  <span className="nc-who">
                    <bdi className="nc-name">{u.display_name}</bdi>
                    <bdi className="nc-user mono">{u.username}</bdi>
                  </span>
                  {start.status === 'busy' && start.id === u.id ? (
                    <span className="nc-hint">
                      <Spinner size={14} />
                      {t('opening')}
                    </span>
                  ) : (
                    <>
                      {i === at && (
                        <span className="nc-hint nc-enter" aria-hidden="true">
                          <kbd>{t('enterKey')}</kbd> {t('toMessage')}
                        </span>
                      )}
                      <span className={i === at ? 'nc-pill nc-pill--main' : 'nc-pill'} aria-hidden="true">
                        {t('messageButton')}
                      </span>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      {start.status === 'error' && (
        <div className="nc-note" role="alert">
          <AlertIcon />
          <div className="nc-note-text">
            <span>{start.kind === 'gone' ? t('startUnavailable') : t('startFailed')}</span>
            {start.kind === 'failed' && (
              <Button variant="secondary" size="md" className="nc-btn" onClick={() => void begin(start.user)}>
                {t('retry')}
              </Button>
            )}
          </div>
        </div>
      )}
    </Modal>
  )
}
