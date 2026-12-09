import { useEffect, useRef, useState } from 'react'
import { ApiError, getConversation, type Conversation, type Member, type Message } from '../api/api'
import { useApp } from '../app/context'
import { closeModal, openModal, useRoute } from '../app/route'
import { GroupViews } from '../groups/GroupViews'
import { t } from '../lang/i18n'
import { Avatar } from '../shared/Avatar'
import { Button } from '../shared/Button'
import { BackIcon, InfoIcon, PanelIcon, Spinner } from '../shared/icons'
import { Link } from '../shared/Link'
import { LoadAlert } from '../shared/LoadAlert'
import { useWide } from '../shared/useMedia'
import { Composer } from './Composer'
import { MessageList } from './MessageList'
import { remember } from './people'
import { onUp } from './realtime'
import { goneInfo } from './system'
import { useChat } from './useChat'

type State = { status: 'loading' } | { status: 'missing' } | { status: 'error' } | { status: 'ok'; chat: Conversation }

/** An open chat: header, messages, composer. The address /chats/{id} is the chat, so a reload comes back to it. */
export function ChatPage({ id }: { id: string }) {
  const { me, markRead } = useApp()
  const wide = useWide()
  const [state, setState] = useState<State>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const stale = useRef(false) // the last refresh of a chat already showing failed
  const heading = useRef<HTMLHeadingElement>(null)
  const infoBtn = useRef<HTMLButtonElement>(null)
  const panelOpen = useRoute().modal?.kind === 'group-info'
  const reload = () => setAttempt((n) => n + 1)
  const [selfLeft, setSelfLeft] = useState(false) // left on purpose (else removed); read from the system line, which Thread holds

  useEffect(() => {
    const ctl = new AbortController()
    getConversation(id, ctl.signal).then(
      (chat) => {
        if (ctl.signal.aborted) return
        stale.current = false
        remember(chat.members)
        setState({ status: 'ok', chat })
      },
      (e) => {
        if (ctl.signal.aborted) return
        stale.current = true
        // A chat already showing stays: an error screen would throw away the text being written.
        setState((s) => (s.status === 'ok' ? s : { status: e instanceof ApiError && (e.status === 404 || e.status === 400) ? 'missing' : 'error' }))
      },
    )
    return () => ctl.abort()
  }, [id, attempt])
  useEffect(() => onUp(() => stale.current && setAttempt((n) => n + 1)), [])

  const opened = state.status === 'ok' ? state.chat.id : null
  useEffect(() => heading.current?.focus({ preventScroll: true }), [opened]) // a new page: tell screen readers
  useEffect(() => (opened ? markRead(opened) : undefined), [opened, markRead]) // opening a chat clears its unread count on this screen

  const back = !wide && (
    <Link to="/" className="icon-link" aria-label={t('backToChats')}>
      <BackIcon size={22} />
    </Link>
  )

  if (state.status !== 'ok') {
    return (
      <main className="chat-page" aria-busy={state.status === 'loading'}>
        <header className="chat-head">{back}</header>
        <div className="chat-body">
          {state.status === 'loading' && (
            <p className="nc-loading" role="status">
              <Spinner size={18} />
              {t('loading')}
            </p>
          )}
          {state.status !== 'loading' && (
            <LoadAlert
              text={state.status === 'missing' ? t('chatMissing') : t('chatLoadFailed')}
              onRetry={
                state.status === 'error'
                  ? () => {
                      setState({ status: 'loading' })
                      setAttempt(attempt + 1)
                    }
                  : undefined
              }
            />
          )}
        </div>
      </main>
    )
  }
  const group = state.chat.type === 'group'
  const left = state.chat.left_at_seq != null
  const other = state.chat.members.find((m) => m.id !== me.id) ?? state.chat.members[0]
  const title = (group ? state.chat.name : other.display_name) || t('someone')
  return (
    <div className="chat-split">
      <main className="chat-page">
        <header className="chat-head">
          {back}
          <Avatar name={title} size={36} group={group} className="avatar-other" />
          <div className="chat-titles">
            <h1 ref={heading} tabIndex={-1} className="chat-name" title={title}>
              <bdi>{title}</bdi>
            </h1>
            {group && <p className="chat-sub">{left ? t(selfLeft ? 'leftSub' : 'removedSub') : t('groupMembers', { n: state.chat.members.length })}</p>}
          </div>
          {group && !left && (
            <button ref={infoBtn} type="button" className="icon-link chat-info" aria-label={t('groupInfo')} aria-expanded={wide ? panelOpen : undefined} onClick={() => (panelOpen ? closeModal() : openModal({ kind: 'group-info' }))}>
              <PanelIcon size={20} />
            </button>
          )}
        </header>
        <Thread id={state.chat.id} title={title} group={group} members={state.chat.members} meId={me.id} wide={wide} leftAt={state.chat.left_at_seq ?? null} onGone={setSelfLeft} onSystem={reload} />
      </main>
      {group && <GroupViews chat={state.chat} title={title} reload={reload} returnTo={infoBtn} />}
    </div>
  )
}

/** The messages and the box to write in. Mounted once the chat itself is known. */
function Thread({ id, title, group, members, meId, wide, leftAt, onGone, onSystem }: { id: string; title: string; group: boolean; members: Member[]; meId: string; wide: boolean; leftAt: number | null; onGone: (left: boolean) => void; onSystem: () => void }) {
  const { state, pending, older, loadOlder, send, retryUnsent, deleteUnsent, retry, retryOlder, trim } = useChat(id)
  const [text, setText] = useState('')
  const box = useRef<HTMLTextAreaElement>(null)
  const ok = state.status === 'ok'
  const empty = ok && state.messages.length === 0 && pending.length === 0
  // A group changed (someone added, removed, renamed): ask for the chat again, which also teaches us new names. Only for
  // a system message newer than what was there at load; older ones also appear while scrolling back.
  const known = useRef<number | null>(null)
  const newest = state.messages.at(-1)?.seq ?? 0
  const system = state.messages.findLast((m) => m.kind === 'system')?.seq ?? 0
  useEffect(() => {
    if (!group || !ok) return
    if (known.current !== null && system > known.current) onSystem()
    known.current = Math.max(known.current ?? newest, system)
  }, [ok, system]) // eslint-disable-line react-hooks/exhaustive-deps -- newest counts only at load; onSystem is a new function each render
  useEffect(() => {
    if (leftAt !== null) onGone(goneInfo(state.messages, leftAt).left)
  }, [leftAt, state.messages, onGone])
  return (
    <>
      {state.status === 'loading' && (
        <div className="chat-body" aria-busy="true">
          <p className="nc-loading" role="status">
            <Spinner size={18} />
            {t('loading')}
          </p>
        </div>
      )}
      {state.status === 'error' && (
        <div className="chat-body">
          <LoadAlert text={t('chatLoadFailed')} onRetry={retry} />
        </div>
      )}
      {empty && (
        <div className="chat-body chat-start">
          <Avatar name={title} size={wide ? 80 : 72} group={group} className="avatar-other" />
          <div className="chat-start-name">
            <bdi>{title}</bdi>
          </div>
          <p className="chat-start-text">{t('chatStart')}</p>
          <Button
            variant="secondary"
            size="md"
            className="chat-start-hi"
            onClick={() => {
              setText(t('hi'))
              box.current?.focus()
            }}
          >
            {t('sayHi')}
          </Button>
        </div>
      )}
      {ok && !empty && (
        <MessageList messages={state.messages} pending={pending} hasMore={state.hasMore} older={older} meId={meId} name={title} group={group} members={members} onOlder={loadOlder} onRetryOlder={retryOlder} onRetryUnsent={retryUnsent} onDeleteUnsent={deleteUnsent} onTrim={trim} />
      )}
      {leftAt === null ? (
        <Composer placeholder={group ? t('messageGroup') : t('messagePlaceholder', { name: title })} value={text} onChange={setText} onSend={send} disabled={!ok} boxRef={box} />
      ) : (
        <ReadOnlyNotice messages={state.messages} leftAt={leftAt} />
      )}
    </>
  )
}

/** Removed or left: the history stays, the box to write in is replaced by this (screen 305). Says why once the system line is loaded. */
function ReadOnlyNotice({ messages, leftAt }: { messages: Message[]; leftAt: number }) {
  const gone = goneInfo(messages, leftAt)
  return (
    <div className="ro-notice" role="status">
      <InfoIcon size={20} />
      <div>
        <div className="ro-title">{gone.left ? t('leftNotice') : gone.by ? t('removedNotice', { name: gone.by }) : t('removedNoticeUnknown')}</div>
        <div className="ro-hint">{t('readOnlyHint')}</div>
      </div>
    </div>
  )
}
