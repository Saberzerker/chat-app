import { useEffect, useId, useState } from 'react'
import { searchChat, SEARCH_MAX, type ListItem, type Message } from '../api/api'
import { useApp } from '../app/context'
import { getRoute, navigate } from '../app/route'
import { chatName, nameOf } from '../chats/people'
import { highlight } from '../chats/searchText'
import { t } from '../lang/i18n'
import { Avatar } from '../shared/Avatar'
import { SearchIcon, Spinner } from '../shared/icons'
import { Modal } from '../shared/Modal'
import { useWide } from '../shared/useMedia'

const WAIT_MS = 300
// shortcut: the server only searches one chat at a time, so messages come from the first few chats; add a cross-chat endpoint to search them all.
const CHATS_SEARCHED = 5
const HITS_PER_CHAT = 3

type Hit = { chat: ListItem; m: Message }
type Row = { kind: 'chat'; chat: ListItem } | ({ kind: 'msg' } & Hit)

/** Chats whose name holds the words, then (empty box) the most recent ones. */
export function matchChats(chats: ListItem[], q: string): ListItem[] {
  const s = q.trim().toLowerCase()
  return (s ? chats.filter((c) => chatName(c).toLowerCase().includes(s)) : chats).slice(0, 8)
}

/** Ctrl+K / Cmd+K anywhere in the app opens the search palette. Returns what to render inside the app frame. */
export function usePalette() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'k' || e.altKey || e.shiftKey) return
      e.preventDefault()
      if (!getRoute().modal) setOpen((o) => !o) // never over another dialog
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])
  return open ? <Palette onClose={() => setOpen(false)} /> : null
}

export function Palette({ onClose }: { onClose: () => void }) {
  const { chats, me } = useApp()
  const wide = useWide()
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<{ for: string; list: Hit[]; busy: boolean }>({ for: '', list: [], busy: false })
  const [at, setAt] = useState(0)
  const listId = useId()
  const typed = q.trim()
  const found = matchChats(chats, typed)

  useEffect(() => {
    if (!typed) return void setHits({ for: '', list: [], busy: false })
    let stale = false
    const timer = setTimeout(async () => {
      setHits((h) => ({ ...h, busy: true }))
      const where = [...new Set([...found, ...chats])].slice(0, CHATS_SEARCHED)
      const list: Hit[] = []
      for (const chat of where) {
        // One after another: the server answers one search per person at a time.
        const page = await searchChat(chat.id, typed).catch(() => null)
        if (stale) return
        page?.results.slice(0, HITS_PER_CHAT).forEach((m) => list.push({ chat, m }))
      }
      setHits({ for: typed, list, busy: false })
    }, WAIT_MS)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [typed]) // eslint-disable-line react-hooks/exhaustive-deps -- the list of chats is read when the words change

  const rows: Row[] = [...found.map((chat) => ({ kind: 'chat' as const, chat })), ...(hits.for === typed ? hits.list.map((h) => ({ kind: 'msg' as const, ...h })) : [])]
  const sel = Math.min(at, Math.max(0, rows.length - 1))

  function go(r: Row) {
    onClose()
    navigate(`/chats/${encodeURIComponent(r.chat.id)}`)
  }
  function onKeyDown(e: React.KeyboardEvent) {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (rows.length) setAt(Math.min(rows.length - 1, Math.max(0, sel + (e.key === 'ArrowDown' ? 1 : -1))))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (rows[sel]) go(rows[sel])
    }
  }

  const firstMsg = found.length
  return (
    <Modal variant={wide ? 'dialog' : 'sheet'} tall title={t('paletteTitle')} onClose={onClose}>
      <label className="nc-search">
        <SearchIcon size={16} />
        <span className="visually-hidden">{t('palettePlaceholder')}</span>
        <input
          data-autofocus
          className="input nc-input"
          role="combobox"
          aria-expanded={rows.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={rows.length ? `${listId}-${sel}` : undefined}
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="go"
          maxLength={SEARCH_MAX}
          placeholder={t('palettePlaceholder')}
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setAt(0)
          }}
          onKeyDown={onKeyDown}
        />
      </label>
      <p className="nc-loading" role="status">
        {hits.busy ? (
          <>
            <Spinner size={16} />
            {t('searching')}
          </>
        ) : typed && hits.for === typed && rows.length === 0 ? (
          t('paletteNone')
        ) : null}
      </p>
      <div className="nc-results">
        <ul id={listId} role="listbox" aria-label={t('paletteTitle')} className="nc-list">
          {rows.map((r, i) => (
            <li
              key={r.kind === 'chat' ? r.chat.id : r.m.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === sel}
              className={i === sel ? 'row nc-row is-active' : 'row nc-row'}
              onMouseMove={() => i !== sel && setAt(i)}
              onClick={() => go(r)}
            >
              {i === 0 && r.kind === 'chat' && <span className="visually-hidden">{t('paletteChats')}: </span>}
              {i === firstMsg && r.kind === 'msg' && <span className="visually-hidden">{t('paletteMessages')}: </span>}
              <Avatar name={chatName(r.chat)} src={r.chat.other_user?.avatar_path} group={r.chat.type === 'group'} size={wide ? 38 : 42} className="avatar-other" />
              <span className="nc-who">
                <bdi className="nc-name">{chatName(r.chat)}</bdi>
                {r.kind === 'msg' && (
                  <span className="nc-user" dir="auto">
                    <bdi>{r.m.sender_id === me.id ? t('you') : nameOf(r.m.sender_id)}</bdi>: {highlight(r.m.content ?? '', typed).map((p, k) => (p.hit ? <mark key={k}>{p.text}</mark> : p.text))}
                  </span>
                )}
              </span>
              {i === sel && (
                <span className="nc-hint nc-enter" aria-hidden="true">
                  <kbd>{t('enterKey')}</kbd> {t('paletteOpen')}
                </span>
              )}
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  )
}
