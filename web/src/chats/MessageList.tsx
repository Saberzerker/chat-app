import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Attachment, Member, Message } from '../api/api'
import { Files } from '../attach/AttachmentFiles'
import { formatSize, percent } from '../attach/files'
import type { Upload } from '../attach/uploadsState'
import { badge, t, useLanguage } from '../lang/i18n'
import { Button } from '../shared/Button'
import { AlertIcon, ClockIcon, CloseIcon, Spinner, ThreadIcon } from '../shared/icons'
import { buildItems, type Item, type RowState } from './items'
import { MessageBubbleExtras, RowActions, type Actions } from './RowParts'
import { MAX_KEPT, type Pending } from './messages'
import { nameOf } from './people'
import { isAtBottom, scrollTopAfterPrepend } from './scroll'
import { systemText } from './system'

const none: Upload[] = [] // a stable default, so the memo below holds

const Row = memo(function Row({ lit, content, files, upload, mine, gap, time, sender, you, state, saved, actions, onRetry, onDelete, onView, onCancel }: { lit: boolean; upload?: Upload; onCancel?: (id: string) => void; saved?: NonNullable<Extract<Item, { content: string }>['saved']>; actions: Actions; files?: Attachment[]; onView: (id: string) => void; content: string; mine: boolean; gap: boolean; time: string | null; sender: string | null; you: boolean; state?: RowState; onRetry?: () => void; onDelete?: () => void }) {
  const named = Array.from(upload?.name ?? content).slice(0, 40).join('')
  return (
    <li className={`msg ${mine ? 'msg--out' : 'msg--in'}${gap ? ' msg--gap' : ''}${lit ? ' is-found' : ''}`} data-mid={saved?.id} tabIndex={saved ? -1 : undefined}>
      {you && <span className="visually-hidden">{t('you')}</span>}
      <div className={`bubble ${mine ? 'bubble-out' : 'bubble-in'} msg-bubble${state === 'sending' ? ' is-pending' : ''}${state === 'failed' ? ' is-failed' : ''}`} dir="auto">
        {sender && <bdi className="msg-sender">{sender}</bdi>}
        {saved && <MessageBubbleExtras forwarded={saved.forwarded} quote={saved.quote} />}
        {files && files.length > 0 && <Files files={files} onView={onView} />}
        {upload?.failed && (
          <div className="upload-card">
            <div className="upload-info">
              <bdi className="upload-name">{upload.name}</bdi>
              <span className="upload-meta">{formatSize(upload.size)}</span>
            </div>
          </div>
        )}
        {upload && !upload.failed && (
          <div className="upload-card">
            <div className="upload-info">
              <bdi className="upload-name">{upload.name}</bdi>
              <span className="upload-meta" role="progressbar" aria-label={t('uploading', { name: upload.name })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent(upload.loaded, upload.size)}>
                {t('uploadProgress', { pct: String(percent(upload.loaded, upload.size)), size: formatSize(upload.size) })}
              </span>
            </div>
            <button type="button" className="avatar avatar-30 icon-btn" aria-label={t('uploadCancel', { name: upload.name })} onClick={() => onCancel?.(upload.id)}>
              <CloseIcon size={14} />
            </button>
          </div>
        )}
        {content}
      </div>
      {saved && <RowActions id={saved.id} root={saved.root} name={named} actions={actions} />}
      {time && <div className="msg-meta">{time}</div>}
      {state === 'sending' && !upload && (
        <div className="msg-meta">
          <ClockIcon size={14} />
          {t('sending')}
        </div>
      )}
      {state === 'failed' && (
        <div className="msg-meta msg-meta--failed" role="alert">
          <AlertIcon />
          <span>{t('notSent')}</span>
          <button type="button" className="btn-secondary unsent-btn unsent-btn--retry" aria-label={t('retrySendNamed', { text: named })} onClick={onRetry}>
            {t('retrySend')}
          </button>
          <button type="button" className="btn-secondary unsent-btn" aria-label={t('deleteUnsentNamed', { text: named })} onClick={onDelete}>
            {t('deleteUnsent')}
          </button>
        </div>
      )}
    </li>
  )
})

type Props = {
  messages: Message[]
  pending: Pending[]
  hasMore: boolean
  older: 'idle' | 'busy' | 'error'
  meId: string
  name: string
  /** A group: others' messages carry their sender's name. `members` is only here so the names are looked up again when it changes. */
  group: boolean
  members: Member[]
  onOlder: (beforeApply: () => void) => void
  onRetryOlder: () => void
  onRetryUnsent: (clientId: string) => void
  onDeleteUnsent: (clientId: string) => void
  onTrim: () => void
  onView: (fileId: string) => void
  actions: Actions
  /** Files still going up: shown as the sender's own bubbles after the pending text. */
  uploads?: Upload[]
  onCancelUpload?: (id: string) => void
  onRetryUpload?: (id: string) => void
  /** Scroll to this message and mark it for a moment (a search result). A new object each time, so the same message can be asked for twice. */
  found?: { id: string } | null
  /** Showing a window around a search result: the button goes to the newest messages by asking for them. */
  detached?: boolean
  onLatest?: () => void
}

/**
 * The scrolling list. It follows new messages only while the reader is at the bottom (otherwise a "latest" button shows),
 * keeps the view still when older messages are added above, and asks for the next older page when the top comes near.
 */
export function MessageList({ messages, pending, hasMore, older, meId, name, group, members, onOlder, onRetryOlder, onRetryUnsent, onDeleteUnsent, onTrim, onView, actions, uploads = none, onCancelUpload, onRetryUpload , found, detached, onLatest }: Props) {
  const lang = useLanguage()
  const box = useRef<HTMLDivElement>(null)
  const topRow = useRef<HTMLLIElement>(null)
  const stick = useRef(true) // at the bottom at the last look
  const snap = useRef<{ scrollTop: number; scrollHeight: number } | null>(null) // taken just as older messages are added
  const seen = useRef<{ last: number; pending: number } | null>(null)
  const [away, setAway] = useState(false)
  const [unseen, setUnseen] = useState(0)
  const [heard, setHeard] = useState('')
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the language changes how dates read
  const items = useMemo(() => buildItems(messages, pending, meId, group, (m) => systemText(m, meId), nameOf, uploads), [messages, pending, uploads, meId, group, members, lang])
  const [lit, setLit] = useState<string | null>(null)
  useEffect(() => {
    if (!found) return
    const el = [...box.current!.querySelectorAll<HTMLElement>('[data-mid]')].find((e) => e.dataset.mid === found.id)
    if (!el) return
    stick.current = false
    setAway(true)
    el.scrollIntoView?.({ block: 'center' })
    el.focus({ preventScroll: true })
    setLit(found.id)
    const timer = setTimeout(() => setLit(null), 3000)
    return () => clearTimeout(timer)
  }, [found])
  const first = messages[0]?.seq
  const last = messages.at(-1)?.seq ?? 0

  useLayoutEffect(() => {
    const el = box.current!
    const before = seen.current
    const unsent = pending.length + uploads.length
    seen.current = { last, pending: unsent }
    if (snap.current) {
      el.scrollTop = scrollTopAfterPrepend(snap.current, el.scrollHeight)
      snap.current = null
      return
    }
    const added = before && last > before.last ? messages.filter((m) => m.seq > before.last && m.sender_id !== meId && m.kind === 'text') : []
    const news = before && last > before.last ? messages.findLast((m) => m.seq > before.last && (m.kind === 'system' || added.includes(m))) : undefined
    if (news) setHeard(news.kind === 'system' ? (systemText(news, meId) ?? '') : `${group ? nameOf(news.sender_id) : name}: ${news.content}`)
    if (!before || stick.current || unsent > before.pending) {
      el.scrollTop = el.scrollHeight
      stick.current = true
      setAway(false)
      setUnseen(0)
    } else if (added.length) {
      setUnseen((n) => n + added.length)
    }
    if (stick.current && messages.length > MAX_KEPT) onTrim()
  }, [first, last, pending.length, uploads.length]) // eslint-disable-line react-hooks/exhaustive-deps -- only when the list changes at either end

  // The button that was pressed disappears: keep the keyboard place in the list.
  const act = (fn: (id: string) => void, id?: string) => {
    if (id) fn(id)
    box.current?.focus()
  }

  // The box shrinks when the composer grows or the phone keyboard opens: stay at the bottom if we were there.
  useEffect(() => {
    const el = box.current!
    const ro = new ResizeObserver(() => stick.current && (el.scrollTop = el.scrollHeight))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // The next older page, when the top row comes within a screen's reach.
  useEffect(() => {
    if (!hasMore || older !== 'idle' || !topRow.current) return
    const io = new IntersectionObserver(
      ([e]) => e.isIntersecting && onOlder(() => (snap.current = { scrollTop: box.current!.scrollTop, scrollHeight: box.current!.scrollHeight })),
      { root: box.current, rootMargin: '400px 0px 0px 0px' },
    )
    io.observe(topRow.current)
    return () => io.disconnect()
  }, [hasMore, older, first]) // eslint-disable-line react-hooks/exhaustive-deps -- onOlder changes with every render; the latest is read when it fires

  return (
    <div className="msgs-wrap">
      <div
        ref={box}
        className="msgs"
        role="region"
        aria-label={t('messagesLabel')}
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scroll area needs the keyboard
        tabIndex={0}
        onScroll={(e) => {
          const at = isAtBottom(e.currentTarget)
          stick.current = at
          setAway(!at)
          if (at) setUnseen(0)
          if (at && messages.length > MAX_KEPT) onTrim()
        }}
      >
        <ul className="msg-list">
          {hasMore && (
            <li ref={topRow} className="msg-older">
              {older === 'busy' && (
                <span role="status">
                  <Spinner size={16} />
                  {t('loadingOlder')}
                </span>
              )}
              {older === 'error' && (
                <>
                  <span>{t('olderFailed')}</span>
                  <Button variant="secondary" size="md" onClick={onRetryOlder}>
                    {t('retry')}
                  </Button>
                </>
              )}
            </li>
          )}
          {items.map((it) =>
            'day' in it ? (
              <li key={it.key} className="msg-day">
                {it.day}
              </li>
            ) : 'system' in it ? (
              <li key={it.key} className="msg-day msg-system">
                {it.system}
              </li>
            ) : 'notice' in it ? (
              <li key={it.key} className="msg-day msg-system msg-notice">
                <ThreadIcon size={15} />
                <span>{t('repliedInThread', { name: it.notice })}</span>
                <button type="button" className="msg-notice-link" onClick={() => actions.thread(it.root)}>
                  {t('viewThread')}
                </button>
              </li>
            ) : (
              <Row key={it.key} lit={!!it.saved && it.saved.id === lit} saved={it.saved} actions={actions} files={it.files} upload={it.upload} onCancel={onCancelUpload} onView={onView} content={it.content} mine={it.mine} gap={it.gap} time={it.time} sender={it.sender} you={group && it.mine && it.gap} state={it.state} onRetry={() => (it.upload ? act(onRetryUpload!, it.upload.id) : act(onRetryUnsent, it.clientId))} onDelete={() => (it.upload ? act(onCancelUpload!, it.upload.id) : act(onDeleteUnsent, it.clientId))} />
            ),
          )}
        </ul>
      </div>
      {(away || detached) && (
        <button
          type="button"
          className="chip btn-secondary jump"
          onClick={() => detached ? onLatest?.() : box.current!.scrollTo({ top: box.current!.scrollHeight, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}
        >
          {t('jumpToLatest')}
          {unseen > 0 && (
            <span className="badge">
              <span aria-hidden="true">{badge(unseen)}</span>
              <span className="visually-hidden">{t('newMessages', { n: unseen })}</span>
            </span>
          )}
        </button>
      )}
      <div className="visually-hidden" role="status">
        {heard}
      </div>
    </div>
  )
}
