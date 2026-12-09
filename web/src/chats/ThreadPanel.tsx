import { useCallback, useEffect, useRef, useState } from 'react'
import { getThread, sendMessage, type Message } from '../api/api'
import { t } from '../lang/i18n'
import { Avatar } from '../shared/Avatar'
import { Button } from '../shared/Button'
import { CloseIcon, Spinner } from '../shared/icons'
import { LoadAlert } from '../shared/LoadAlert'
import { Modal } from '../shared/Modal'
import { Composer } from './Composer'
import { clock } from './format'
import { nameOf } from './people'
import { onMessage } from './realtime'
import { MessageBubbleExtras, previewOf, ReplyBar } from './RowParts'

type View = { status: 'loading' | 'error' | 'ok'; root: Message | null; replies: Message[]; more: boolean; moreFailed: boolean }
const first: View = { status: 'loading', root: null, replies: [], more: false, moreFailed: false }
const addReplies = (have: Message[], got: Message[]) => [...have, ...got.filter((m) => !have.some((h) => h.id === m.id))].sort((a, b) => a.seq - b.seq)

/**
 * Screen 412: the first message of a thread and every reply to it, with a box that replies in it. A panel beside the chat
 * on desktop, a sheet on phones. `target` is the message the next reply answers (the first message until a reply is chosen).
 */
export function ThreadPanel({ chatId, root, target, meId, wide, onTarget, onClose }: { chatId: string; root: string; target: string; meId: string; wide: boolean; onTarget: (id: string) => void; onClose: () => void }) {
  const [view, setView] = useState<View>(first)
  const [text, setText] = useState('')
  const [failed, setFailed] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const last = useRef(0)
  const newest = view.replies.at(-1)?.seq ?? 0
  useEffect(() => void (last.current = newest), [newest])

  /** The replies after the ones held (all of them on the first call). Throws nothing: failures show in `view`. */
  const load = useCallback(
    async (initial: boolean) => {
      try {
        const p = await getThread(root, initial ? 0 : last.current)
        setView((v) => ({ status: 'ok', root: initial ? p.root : v.root, replies: addReplies(initial ? [] : v.replies, p.messages), more: p.has_more, moreFailed: false }))
      } catch {
        setView((v) => (initial ? { ...first, status: 'error' } : { ...v, moreFailed: true }))
      }
    },
    [root],
  )
  useEffect(() => void load(true), [load])
  // A reply to this thread arrives live: it carries ids only, so ask for the thread's newer replies.
  useEffect(() => onMessage((m) => m.conversation_id === chatId && m.thread_root_id === root && void load(false)), [chatId, root, load])

  // Desktop panel: focus goes in when it opens and back to where it came from when it closes (a sheet does this itself).
  useEffect(() => {
    if (!wide) return
    const opener = document.activeElement as HTMLElement | null
    heading.current?.focus({ preventScroll: true })
    return () => void (opener?.isConnected && opener.focus({ preventScroll: true }))
  }, [wide])

  const answered = target === root ? view.root : view.replies.find((m) => m.id === target)
  async function reply(body: string): Promise<boolean> {
    setFailed(false)
    try {
      const m = await sendMessage(chatId, crypto.randomUUID(), body, target)
      setView((v) => ({ ...v, replies: addReplies(v.replies, [m]) }))
      onTarget(root)
      return true
    } catch {
      setText((now) => now || body) // not sent: the words come back
      setFailed(true)
      return false
    }
  }

  const body = (
    <>
      {view.status === 'loading' && (
        <p className="nc-loading" role="status">
          <Spinner size={18} />
          {t('loading')}
        </p>
      )}
      {view.status === 'error' && <LoadAlert text={t('threadLoadFailed')} onRetry={() => (setView(first), void load(true))} />}
      {view.status === 'ok' && (
        <div className="thread-scroll">
          {view.root && (
            <div className="thread-root">
              <span className="thread-label">{t('originalMessage')}</span>
              <ThreadMessage m={view.root} meId={meId} onReply={onTarget} />
            </div>
          )}
          <p className="thread-count">{view.replies.length > 0 ? t('threadReplies', { n: view.replies.length }) : t('threadEmpty')}</p>
          <ul className="thread-list">
            {view.replies.map((m) => (
              <li key={m.id}>
                <ThreadMessage m={m} meId={meId} root={root} onReply={onTarget} />
              </li>
            ))}
          </ul>
          {view.more && (
            <Button variant="secondary" size="md" onClick={() => void load(false)}>
              {t('threadMore')}
            </Button>
          )}
          {view.moreFailed && (
            <p role="alert" className="composer-warn">
              {t('threadMoreFailed')}
            </p>
          )}
        </div>
      )}
      {failed && (
        <p role="alert" className="composer-warn thread-warn">
          {t('threadSendFailed')}
        </p>
      )}
      <Composer
        placeholder={t('replyInThread')}
        value={text}
        onChange={setText}
        disabled={view.status !== 'ok'}
        boxRef={box}
        bar={target !== root && answered ? <ReplyBar name={nameOf(answered.sender_id)} text={previewOf(answered)} onCancel={() => onTarget(root)} /> : undefined}
        onSend={(v) => (void reply(v), true)}
      />
    </>
  )
  if (!wide)
    return (
      <Modal variant="sheet" tall title={t('threadTitle')} onClose={onClose}>
        {body}
      </Modal>
    )
  return (
    <aside className="thread-panel" aria-label={t('threadTitle')}>
      <div className="thread-head">
        <h2 ref={heading} tabIndex={-1} className="modal-title">
          {t('threadTitle')}
        </h2>
        <button type="button" className="avatar avatar-36 icon-btn" aria-label={t('close')} onClick={onClose}>
          <CloseIcon size={17} />
        </button>
      </div>
      {body}
    </aside>
  )
}

/** A sender, the time, the quote when it answers a reply (not the first message), and the words. */
function ThreadMessage({ m, meId, root, onReply }: { m: Message; meId: string; root?: string; onReply: (id: string) => void }) {
  const mine = m.sender_id === meId
  const who = mine ? t('you') : nameOf(m.sender_id)
  return (
    <div className="thread-msg">
      <Avatar name={who} size={32} className={mine ? undefined : 'avatar-other'} />
      <div className="thread-body">
        <div className="thread-by">
          <b>
            <bdi>{who}</bdi>
          </b>{' '}
          · <time dateTime={m.created_at}>{clock(new Date(m.created_at))}</time>
        </div>
        <MessageBubbleExtras forwarded={m.forwarded_from} quote={root && m.reply_to_id !== root ? m.reply_to : null} />
        <div className="thread-text" dir="auto">
          {m.content || previewOf(m)}
        </div>
        <button type="button" className="thread-reply" aria-label={t('replyNamed', { text: Array.from(previewOf(m)).slice(0, 40).join('') })} onClick={() => onReply(m.id)}>
          {t('reply')}
        </button>
      </div>
    </div>
  )
}
