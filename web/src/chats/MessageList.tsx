import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react'
import type { Attachment, Member, Message } from '../api/api'
import { openModal } from '../app/route'
import { Files } from '../attach/AttachmentFiles'
import { formatSize, percent } from '../attach/files'
import type { Upload } from '../attach/uploadsState'
import { badge, t, useLanguage } from '../lang/i18n'
import { Button } from '../shared/Button'
import { Avatar } from '../shared/Avatar'
import { AlertIcon, ClockIcon, CloseIcon, EditIcon, MoreIcon, Spinner, ThreadIcon, TickIcon } from '../shared/icons'
import { MessageBody } from '../format/MessageBody'
import { LinkCard } from '../links/LinkCard'
import { buildItems, type Item, type RowState } from './items'
import { MessageBubbleExtras, RowActions, type Actions } from './RowParts'
import { MessageMenu, type MenuTarget } from './MessageMenu'
import { TranslateNote } from '../translate/TranslateNote'
import { useTranslateInView, useTranslation } from '../translate/translate'
import { EDIT_MS, MAX_KEPT, type Pending } from './messages'
import { nameOf } from './people'
import { isAtBottom, scrollTopAfterPrepend } from './scroll'
import { systemText } from './system'
import { type Cursor, type Tick, tickOf } from './ticks'

const none: Upload[] = [] // a stable default, so the memo below holds

const tickLabel = { sent: 'tickSent', delivered: 'tickDelivered', read: 'tickRead' } as const

type Open = (t: MenuTarget) => void
const LONG_PRESS_MS = 500
const MOVED_PX = 10

const Row = memo(function Row({ autoTranslate, k, tab, id, created, edited, text, nav, lit, content, files, upload, mine, gap, time, tick, sender, senderId, you, state, saved, actions, onRetry, onDelete, onView, onCancel, onOpen, onEdit }: { autoTranslate: boolean; k: string; tab: boolean; id?: string; created?: number; edited: boolean; text?: boolean; nav: boolean; lit: boolean; upload?: Upload; onCancel?: (id: string) => void; saved?: NonNullable<Extract<Item, { content: string }>['saved']>; actions: Actions; files?: Attachment[]; onView: (id: string) => void; content: string; mine: boolean; gap: boolean; time: string | null; tick: Tick | null; sender: string | null; senderId: string | null; you: boolean; state?: RowState; onRetry?: () => void; onDelete?: () => void; onOpen: Open; onEdit: (t: MenuTarget) => void }) {
  const named = Array.from(upload?.name ?? content).slice(0, 40).join('')
  const li = useRef<HTMLLIElement>(null)
  const received = !!saved && !mine && !!text && !!content.trim() // someone else's text message, saved and not deleted
  const tr = useTranslation(received ? saved!.id : undefined)
  useTranslateInView(li, received && autoTranslate && actions.translate ? () => actions.translate!(saved!.id, true) : null)
  const press = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null)
  const moved = useRef(false) // a finger that moved away: Android still sends a contextmenu, which must not open the menu
  const target = (x: number, y: number): MenuTarget => ({ id: id!, content, created: created!, mine, text, x, y })
  const at = (el: HTMLElement) => {
    const r = el.getBoundingClientRect()
    return target(mine ? r.right - 220 : r.left, r.bottom)
  }
  const stop = () => {
    if (press.current) clearTimeout(press.current.timer)
    press.current = null
  }
  // Right-click, the Menu key, Shift+F10 and (on Android) a long press all arrive as "contextmenu"; a key press has no pointer position.
  const onContext = (e: MouseEvent<HTMLElement>) => {
    if (!nav) return
    e.preventDefault()
    const key = e.clientX === 0 && e.clientY === 0
    if (moved.current && !key) return
    onOpen(key ? at(e.currentTarget) : target(e.clientX, e.clientY))
  }
  // A long press with a finger (iOS never sends "contextmenu"); moving or lifting first is a scroll or a tap.
  const onDown = (e: PointerEvent<HTMLElement>) => {
    moved.current = false
    if (!nav || e.pointerType === 'mouse') return
    const { clientX: x, clientY: y } = e
    press.current = { x, y, timer: setTimeout(() => ((press.current = null), onOpen(target(x, y))), LONG_PRESS_MS) }
  }
  const onMove = (e: PointerEvent<HTMLElement>) => {
    if (press.current && Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > MOVED_PX) {
      moved.current = true
      stop()
    }
  }
  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget || e.key !== 'Enter') return
    e.preventDefault() // else the same Enter would press the menu's first item, which takes focus
    onOpen(at(e.currentTarget))
  }
  const tools = (e: MouseEvent<HTMLButtonElement>, edit: boolean) => {
    const r = e.currentTarget.getBoundingClientRect()
    const t = target(r.left, r.bottom)
    return edit ? onEdit(t) : onOpen(t)
  }
  // Everything above the text in the first bubble: sender, quote, files and upload cards (MessageBody puts it there).
  const head = sender || saved || (files && files.length > 0) || upload ? (
    <>
      {sender && (
        <button type="button" className="msg-sender" onClick={() => openModal({ kind: 'profile', id: senderId!, panel: true })}>
          <bdi>{sender}</bdi>
        </button>
      )}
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
    </>
  ) : null
  return (
    <li
      className={`msg ${mine ? 'msg--out' : 'msg--in'}${gap ? ' msg--gap' : ''}${lit ? ' is-found' : ''}`}
      data-nav={nav || undefined}
      data-mid={saved?.id}
      data-key={k}
      data-id={id}
      tabIndex={nav ? (tab ? 0 : -1) : undefined}
      onContextMenu={onContext}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={stop}
      onPointerCancel={stop}
      onPointerLeave={stop}
      onKeyDown={onKey}
      ref={li}
    >
      {you && <span className="visually-hidden">{t('you')}</span>}
      <MessageBody
        content={tr?.status === 'done' && !tr.original ? tr.text! : content}
        bubble={`bubble ${mine ? 'bubble-out' : 'bubble-in'} msg-bubble${state === 'sending' ? ' is-pending' : ''}${state === 'failed' ? ' is-failed' : ''}`}
        lead={head}
        tail={
          <>
            {edited && <span className="msg-edited"> {t('edited')}</span>}
            {tr && <TranslateNote id={saved!.id} tr={tr} />}
          </>
        }
      />
      <LinkCard content={content} />
      {/* With a mouse: one hover bar over the bubble's top corner, growing toward the middle of the chat. On touch: the actions under the bubble. */}
      {(saved || nav) && (
        <div className="msg-hover">
          {saved && <RowActions id={saved.id} root={saved.root} name={named} actions={actions} received={received} />}
          {nav && (
            // Desktop with a mouse only (CSS). Keyboard and touch use the menu, so these buttons stay out of the tab order.
            <div className="msg-tools" role="toolbar" aria-label={t('messageActions')}>
              {mine && text && Date.now() - created! < EDIT_MS && (
                <button type="button" tabIndex={-1} className="msg-tool" aria-label={t('edit')} onClick={(e) => tools(e, true)}>
                  <EditIcon size={17} />
                </button>
              )}
              <button type="button" tabIndex={-1} className="msg-tool" aria-label={t('more')} onClick={(e) => tools(e, false)}>
                <MoreIcon size={17} />
              </button>
            </div>
          )}
        </div>
      )}
      {time && (
        <div className="msg-meta">
          {time}
          {tick && <TickIcon status={tick} label={t(tickLabel[tick])} />}
        </div>
      )}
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
  /** The other members' cursors: the ticks of my messages come from them. */
  cursors: Cursor[]
  /** Who is typing now (people ids), shown under the messages. */
  typers: string[]
  /** The newest message is in view at the bottom: tell the server it was read. */
  onSeen: (seq: number) => void
  onOlder: (beforeApply: () => void) => void
  onRetryOlder: () => void
  onRetryUnsent: (clientId: string) => void
  onDeleteUnsent: (clientId: string) => void
  onTrim: () => void
  /** I am an admin of this group: I may delete anyone's message. */
  admin?: boolean
  onEdit: (id: string, content: string, created: number) => void
  onDeleteMessage: (id: string, content: string) => void
  onView: (fileId: string) => void
  actions: Actions
  /** Files still going up: shown as the sender's own bubbles after the pending text. */
  uploads?: Upload[]
  onCancelUpload?: (id: string) => void
  onRetryUpload?: (id: string) => void
  /** A search result to scroll to and mark, and a window in the past that needs Latest. */
  found?: { id: string } | null
  detached?: boolean
  onLatest?: () => void
  /** "Translate messages I receive" is on: received messages are translated as they come into view. */
  autoTranslate?: boolean
}

/**
 * The scrolling list. It follows new messages only while the reader is at the bottom (otherwise a "latest" button shows),
 * keeps the view still when older messages are added above, and asks for the next older page when the top comes near.
 */
export function MessageList({ messages, pending, hasMore, older, meId, name, group, members, cursors, typers, onSeen, onOlder, onRetryOlder, onRetryUnsent, onDeleteUnsent, onTrim, admin = false, onEdit, onDeleteMessage, onView, actions, uploads = none, onCancelUpload, onRetryUpload, found, detached = false, onLatest, autoTranslate = false }: Props) {
  const lang = useLanguage()
  const box = useRef<HTMLDivElement>(null)
  const topRow = useRef<HTMLLIElement>(null)
  const stick = useRef(true) // at the bottom at the last look
  const snap = useRef<{ scrollTop: number; scrollHeight: number } | null>(null) // taken just as older messages are added
  const seen = useRef<{ last: number; pending: number } | null>(null)
  const [away, setAway] = useState(false)
  const [unseen, setUnseen] = useState(0)
  const [heard, setHeard] = useState('')
  const [menu, setMenu] = useState<MenuTarget | null>(null)
  const [cur, setCur] = useState<string | null>(null) // the message the arrow keys are on (one tab stop for the whole list)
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
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the language changes how dates read
  const items = useMemo(() => buildItems(messages, pending, meId, group, (m) => systemText(m, meId), nameOf, uploads, (m) => (m.kind === 'text' || m.kind === 'media' ? tickOf(Date.parse(m.created_at), m.seq, cursors) : null)), [messages, pending, uploads, meId, group, members, cursors, lang])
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

  // Read: the newest message is in view (the reader is at the bottom of a visible page). Checked again when the page comes back.
  useEffect(() => {
    const tell = () => !away && last > 0 && document.visibilityState === 'visible' && onSeen(last)
    tell()
    document.addEventListener('visibilitychange', tell)
    return () => document.removeEventListener('visibilitychange', tell)
  }, [away, last]) // eslint-disable-line react-hooks/exhaustive-deps -- onSeen is a new function each render

  const open = useCallback((t: MenuTarget) => setMenu(t), [])
  const edit = useCallback((t: MenuTarget) => onEdit(t.id, t.content, t.created), []) // eslint-disable-line react-hooks/exhaustive-deps -- the latest onEdit is read when it fires
  const navigable = items.filter((it) => 'content' in it && it.id && !it.state)
  const tabKey = cur && navigable.some((it) => it.key === cur) ? cur : navigable.at(-1)?.key
  // Up and Down move between messages; Enter on one opens its menu.
  const onListKey = (e: KeyboardEvent) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('li[data-nav]')
    if (!row || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('li[data-nav]')]
    const to = rows[rows.indexOf(row) + (e.key === 'ArrowUp' ? -1 : 1)]
    if (!to) return
    e.preventDefault()
    to.focus()
  }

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
        <ul className="msg-list" onKeyDown={onListKey} onFocus={(e) => setCur((e.target as HTMLElement).closest<HTMLElement>('li[data-nav]')?.dataset.key ?? cur)}>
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
              <Row key={it.key} autoTranslate={autoTranslate} k={it.key} tab={it.key === tabKey} id={it.id} created={it.created} edited={!!it.edited} text={it.text} nav={!!it.id && !it.state} lit={!!it.saved && it.saved.id === lit} saved={it.saved} actions={actions} files={it.files} upload={it.upload} onCancel={onCancelUpload} onView={onView} content={it.content} mine={it.mine} gap={it.gap} time={it.time} sender={it.sender} senderId={it.senderId} you={group && it.mine && it.gap} state={it.state} tick={it.tick} onOpen={open} onEdit={edit} onRetry={() => (it.upload ? act(onRetryUpload!, it.upload.id) : act(onRetryUnsent, it.clientId))} onDelete={() => (it.upload ? act(onCancelUpload!, it.upload.id) : act(onDeleteUnsent, it.clientId))} />
            ),
          )}
        </ul>
      </div>
      {menu && <MessageMenu target={menu} canDelete={menu.mine || admin} onTranslate={actions.translate} onEdit={edit} onDelete={(t) => onDeleteMessage(t.id, t.content)} onClose={() => setMenu(null)} />}
      {typers.length > 0 && <Typing ids={typers} group={group} name={name} members={members} />}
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

/** The dots under the messages: one bubble in a 1-1, in a group their initials and who they are (up to 3 named). */
function Typing({ ids, group, name, members }: { ids: string[]; group: boolean; name: string; members: Member[] }) {
  const names = ids.map((id) => (group ? nameOf(id) : name))
  const text = names.length === 1 ? t('typingOne', { a: names[0] }) : names.length === 2 ? t('typingTwo', { a: names[0], b: names[1] }) : t('typingMany', { a: names[0], b: names[1], n: names.length - 2 })
  const dots = (
    <span className="typing-dots">
      <span className="dot" />
      <span className="dot" />
      <span className="dot" />
    </span>
  )
  return (
    <div className="typing" role="status">
      {group && (
        <span className="typing-faces" aria-hidden="true">
          {names.slice(0, 3).map((n, i) => (
            <Avatar key={ids[i]} name={n} src={members.find((m) => m.id === ids[i])?.avatar_path} size={24} className="typing-face" />
          ))}
        </span>
      )}
      <span className="bubble bubble-in typing-bubble">
        {dots}
        {group ? <span className="typing-text">{text}</span> : <span className="visually-hidden">{text}</span>}
      </span>
    </div>
  )
}
