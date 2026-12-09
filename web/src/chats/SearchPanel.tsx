import { useEffect, useRef, useState } from 'react'
import { ApiError, searchChat, SEARCH_MAX, type Message } from '../api/api'
import { t } from '../lang/i18n'
import { Button } from '../shared/Button'
import { CloseIcon, SearchIcon, Spinner } from '../shared/icons'
import { Modal } from '../shared/Modal'
import { dayLabel } from './format'
import { nameOf } from './people'
import { quoteText } from './RowParts'
import { highlight } from './searchText'

type View =
  | { s: 'empty' }
  | { s: 'busy'; keep: Message[] }
  | { s: 'ok'; results: Message[]; total: number; more: boolean; moreFailed: boolean }
  | { s: 'error'; why: 'busy' | 'gone' | 'down' }
const CAP = 1000 // the server stops counting here
const WAIT_MS = 300

/**
 * Screen 401: search in this chat. A panel beside the chat on desktop, a sheet on phones (the phone design marks the hits in the
 * chat itself and steps with arrows; here the same results are a list, as on desktop). The server answers one search per person at a
 * time, so a new one starts only when the last has answered, with the newest words typed.
 */
export function SearchPanel({ chatId, meId, wide, onJump, onClose }: { chatId: string; meId: string; wide: boolean; onJump: (m: Message) => void; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [view, setView] = useState<View>({ s: 'empty' })
  const want = useRef('')
  const running = useRef(false)
  const shownFor = useRef('') // the words the list on screen was searched with: they decide the marks
  const input = useRef<HTMLInputElement>(null)
  const typed = q.trim()

  async function run() {
    if (running.current) return
    running.current = true
    try {
      for (;;) {
        const asked = want.current
        if (!asked) return setView({ s: 'empty' })
        setView((v) => ({ s: 'busy', keep: v.s === 'ok' ? v.results : v.s === 'busy' ? v.keep : [] }))
        try {
          const p = await searchChat(chatId, asked)
          if (want.current !== asked) continue // typed more meanwhile
          shownFor.current = asked
          setView({ s: 'ok', results: p.results, total: p.total_count, more: p.has_more, moreFailed: false })
        } catch (e) {
          if (want.current !== asked) continue
          const status = e instanceof ApiError ? e.status : 0
          setView({ s: 'error', why: status === 504 ? 'busy' : status === 403 || status === 404 ? 'gone' : 'down' })
        }
        return
      }
    } finally {
      running.current = false
    }
  }
  useEffect(() => {
    want.current = typed
    if (!typed) return void setView({ s: 'empty' })
    const timer = setTimeout(() => void run(), WAIT_MS)
    return () => clearTimeout(timer)
  }, [typed]) // eslint-disable-line react-hooks/exhaustive-deps -- run reads refs only

  async function more() {
    if (view.s !== 'ok') return
    const have = view
    try {
      const p = await searchChat(chatId, shownFor.current, have.results.length)
      setView({ s: 'ok', results: [...have.results, ...p.results.filter((m) => !have.results.some((h) => h.id === m.id))], total: p.total_count, more: p.has_more, moreFailed: false })
    } catch {
      setView({ ...have, moreFailed: true })
    }
  }

  useEffect(() => {
    if (!wide) return
    const opener = document.activeElement as HTMLElement | null
    input.current?.focus()
    return () => void (opener?.isConnected && opener.focus({ preventScroll: true }))
  }, [wide])

  const list = view.s === 'ok' ? view.results : view.s === 'busy' ? view.keep : []
  const body = (
    <div className="search-body">
      <label className="nc-search">
        <SearchIcon size={16} />
        <span className="visually-hidden">{t('searchInChat')}</span>
        <input ref={input} data-autofocus type="search" className="nc-input" maxLength={SEARCH_MAX} autoComplete="off" placeholder={t('searchInChat')} value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      <p className="search-count" role="status" aria-busy={view.s === 'busy'}>
        {view.s === 'busy' && (
          <>
            <Spinner size={14} /> {t('searching')}
          </>
        )}
        {view.s === 'ok' && (view.total === 0 ? t('searchNone') : view.total >= CAP ? t('searchResultsMany', { n: CAP }) : t('chatSearchResults', { n: view.total }))}
        {view.s === 'empty' && t('searchHint')}
      </p>
      {view.s === 'error' && (
        <div role="alert" className="alert">
          <div className="alert-body">
            <div className="alert-text">{view.why === 'busy' ? t('searchBusy') : view.why === 'gone' ? t('searchGone') : t('searchDown')}</div>
            {view.why !== 'gone' && (
              <Button variant="secondary" size="md" className="nc-btn" onClick={() => void run()}>
                {t('retry')}
              </Button>
            )}
          </div>
        </div>
      )}
      <ul className="search-list" aria-busy={view.s === 'busy'}>
        {list.map((m) => (
          <li key={m.id}>
            <button type="button" className="search-hit" onClick={() => onJump(m)}>
              <span className="search-by">
                <bdi>{m.sender_id === meId ? t('you') : nameOf(m.sender_id)}</bdi> · {dayLabel(new Date(m.created_at))}
              </span>
              {m.reply_to && <span className="search-parent">{t('searchReplyTo', { name: nameOf(m.reply_to.sender_id), text: quoteText(m.reply_to) })}</span>}
              <span className="search-text" dir="auto">
                {highlight(m.content ?? '', shownFor.current).map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : p.text))}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {view.s === 'ok' && view.more && (
        <Button variant="secondary" size="md" onClick={() => void more()}>
          {t('searchMore')}
        </Button>
      )}
      {view.s === 'ok' && view.moreFailed && (
        <p role="alert" className="composer-warn">
          {t('searchMoreFailed')}
        </p>
      )}
    </div>
  )
  if (!wide)
    return (
      <Modal variant="sheet" tall title={t('searchInChat')} onClose={onClose}>
        {body}
      </Modal>
    )
  return (
    <aside className="thread-panel" aria-label={t('searchInChat')}>
      <div className="thread-head">
        <h2 className="modal-title">
          {t('searchInChat')}
        </h2>
        <button type="button" className="avatar avatar-36 icon-btn" aria-label={t('close')} onClick={onClose}>
          <CloseIcon size={17} />
        </button>
      </div>
      {body}
    </aside>
  )
}
