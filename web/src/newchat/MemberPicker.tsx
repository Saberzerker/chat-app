import { useId, useRef, useState } from 'react'
import type { User } from '../api/api'
import { useApp } from '../app/context'
import { t } from '../lang/i18n'
import { Avatar } from '../shared/Avatar'
import { Handle } from '../shared/Handle'
import { CloseIcon, SearchIcon, Spinner } from '../shared/icons'
import { LoadAlert } from '../shared/LoadAlert'
import { useWide } from '../shared/useMedia'
import { SEARCH_MAX, useUserSearch } from './useUserSearch'

/** Chosen people as chips, a search box and the list to choose from (screen 301). Used by New group and by Add members. */
export function MemberPicker({ picked, onChange, max, maxNote, exclude, boxRef }: { picked: User[]; onChange: (p: User[]) => void; max: number; maxNote: string; exclude?: ReadonlySet<string>; boxRef?: React.RefObject<HTMLInputElement | null> }) {
  const wide = useWide()
  const { me, chats } = useApp()
  const [text, setText] = useState('')
  const search = useUserSearch(text)
  const listId = useId()
  const own = useRef<HTMLInputElement>(null)
  const searchBox = boxRef ?? own

  const isPicked = (id: string) => picked.some((p) => p.id === id)
  const toggle = (u: User) => onChange(picked.some((x) => x.id === u.id) ? picked.filter((x) => x.id !== u.id) : picked.length < max ? [...picked, u] : picked)
  /** The pressed button goes away with its chip: the keyboard moves to a neighbour, or the search box after the last one. */
  function removeChip(u: User, button: HTMLElement) {
    const li = button.closest('li')
    const next = (li?.nextElementSibling ?? li?.previousElementSibling)?.querySelector('button')
    ;(next ?? searchBox.current)?.focus()
    toggle(u)
  }
  const full = picked.length >= max
  const out = (u: User) => u.id !== me.id && !exclude?.has(u.id)

  // Nothing typed: the people of the 1-1 chats, already here. Someone with none gets the server's suggestions.
  const friends = search.query === '' ? chats.flatMap((c) => c.other_user ?? []).filter(out) : []
  const status = friends.length ? 'ok' : search.status
  const items = friends.length ? friends : search.items.filter(out)
  return (
    <>
      {picked.length > 0 && (
        <ul className="ng-chips" aria-label={t('pickedCount', { n: picked.length })}>
          {picked.map((u) => (
            <li key={u.id} className="ng-chip">
              <Avatar name={u.display_name} src={u.avatar_path} size={28} className="avatar-other" />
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
                      <Avatar name={u.display_name} src={u.avatar_path} size={wide ? 38 : 42} className="avatar-other" />
                      <span className="nc-who">
                        <bdi className="nc-name">{u.display_name}</bdi>
                        <Handle user={u} className="nc-user mono" />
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
        {full ? maxNote : ''}
      </p>
    </>
  )
}

const CheckIcon = () => (
  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 12l4 4 10-10" />
  </svg>
)
