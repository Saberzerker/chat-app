import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Member, Message } from '../api/api'
import { badge, t, useLanguage } from '../lang/i18n'
import { Button } from '../shared/Button'
import { Avatar } from '../shared/Avatar'
import { AlertIcon, ClockIcon, Spinner, TickIcon } from '../shared/icons'
import { buildItems, type RowState } from './items'
import { MAX_KEPT, type Pending } from './messages'
import { nameOf } from './people'
import { isAtBottom, scrollTopAfterPrepend } from './scroll'
import { systemText } from './system'
import { type Cursor, type Tick, tickOf } from './ticks'

const tickLabel = { sent: 'tickSent', delivered: 'tickDelivered', read: 'tickRead' } as const

const Row = memo(function Row({ content, mine, gap, time, tick, sender, you, state, onRetry, onDelete }: { content: string; mine: boolean; gap: boolean; time: string | null; tick: Tick | null; sender: string | null; you: boolean; state?: RowState; onRetry?: () => void; onDelete?: () => void }) {
  const named = Array.from(content).slice(0, 40).join('')
  return (
    <li className={`msg ${mine ? 'msg--out' : 'msg--in'}${gap ? ' msg--gap' : ''}`}>
      {you && <span className="visually-hidden">{t('you')}</span>}
      <div className={`bubble ${mine ? 'bubble-out' : 'bubble-in'} msg-bubble${state === 'sending' ? ' is-pending' : ''}${state === 'failed' ? ' is-failed' : ''}`} dir="auto">
        {sender && <bdi className="msg-sender">{sender}</bdi>}
        {content}
      </div>
      {time && (
        <div className="msg-meta">
          {time}
          {tick && <TickIcon status={tick} label={t(tickLabel[tick])} />}
        </div>
      )}
      {state === 'sending' && (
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
}

/**
 * The scrolling list. It follows new messages only while the reader is at the bottom (otherwise a "latest" button shows),
 * keeps the view still when older messages are added above, and asks for the next older page when the top comes near.
 */
export function MessageList({ messages, pending, hasMore, older, meId, name, group, members, cursors, typers, onSeen, onOlder, onRetryOlder, onRetryUnsent, onDeleteUnsent, onTrim }: Props) {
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
  const items = useMemo(() => buildItems(messages, pending, meId, group, (m) => systemText(m, meId), nameOf, (m) => (m.kind === 'text' ? tickOf(Date.parse(m.created_at), m.seq, cursors) : null)), [messages, pending, meId, group, members, cursors, lang])
  const first = messages[0]?.seq
  const last = messages.at(-1)?.seq ?? 0

  useLayoutEffect(() => {
    const el = box.current!
    const before = seen.current
    seen.current = { last, pending: pending.length }
    if (snap.current) {
      el.scrollTop = scrollTopAfterPrepend(snap.current, el.scrollHeight)
      snap.current = null
      return
    }
    const added = before && last > before.last ? messages.filter((m) => m.seq > before.last && m.sender_id !== meId && m.kind === 'text') : []
    const news = before && last > before.last ? messages.findLast((m) => m.seq > before.last && (m.kind === 'system' || added.includes(m))) : undefined
    if (news) setHeard(news.kind === 'system' ? (systemText(news, meId) ?? '') : `${group ? nameOf(news.sender_id) : name}: ${news.content}`)
    if (!before || stick.current || pending.length > before.pending) {
      el.scrollTop = el.scrollHeight
      stick.current = true
      setAway(false)
      setUnseen(0)
    } else if (added.length) {
      setUnseen((n) => n + added.length)
    }
    if (stick.current && messages.length > MAX_KEPT) onTrim()
  }, [first, last, pending.length]) // eslint-disable-line react-hooks/exhaustive-deps -- only when the list changes at either end

  // Read: the newest message is in view (the reader is at the bottom of a visible page). Checked again when the page comes back.
  useEffect(() => {
    const tell = () => !away && last > 0 && document.visibilityState === 'visible' && onSeen(last)
    tell()
    document.addEventListener('visibilitychange', tell)
    return () => document.removeEventListener('visibilitychange', tell)
  }, [away, last]) // eslint-disable-line react-hooks/exhaustive-deps -- onSeen is a new function each render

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
            ) : (
              <Row key={it.key} content={it.content} mine={it.mine} gap={it.gap} time={it.time} sender={it.sender} you={group && it.mine && it.gap} state={it.state} onRetry={() => act(onRetryUnsent, it.clientId)} onDelete={() => act(onDeleteUnsent, it.clientId)} tick={it.tick} />
            ),
          )}
        </ul>
      </div>
      {typers.length > 0 && <Typing ids={typers} group={group} name={name} />}
      {away && (
        <button
          type="button"
          className="chip btn-secondary jump"
          onClick={() => box.current!.scrollTo({ top: box.current!.scrollHeight, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}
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
function Typing({ ids, group, name }: { ids: string[]; group: boolean; name: string }) {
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
            <Avatar key={ids[i]} name={n} size={24} className="typing-face" />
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
