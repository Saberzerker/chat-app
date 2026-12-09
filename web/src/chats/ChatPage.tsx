import { useEffect, useMemo, useRef, useState } from 'react'
import { ApiError, getConversation, type Conversation, type Member, type Message } from '../api/api'
import { useApp } from '../app/context'
import { inArchive, openModal } from '../app/route'
import { NotifyPrompt } from '../notify/NotifyPrompt'
import { shouldAsk } from '../notify/push'
import { t } from '../lang/i18n'
import { Avatar } from '../shared/Avatar'
import { Button } from '../shared/Button'
import { BackIcon, SearchIcon, Spinner } from '../shared/icons'
import { Link } from '../shared/Link'
import { LoadAlert } from '../shared/LoadAlert'
import { useWide } from '../shared/useMedia'
import { AttachMenu } from '../attach/AttachMenu'
import { viewables } from '../attach/files'
import { MediaViewer } from '../attach/MediaViewer'
import { UploadTray } from '../attach/UploadTray'
import { useUploads } from '../attach/useUploads'
import { Composer } from './Composer'
import { ForwardPicker } from './ForwardPicker'
import { MessageList } from './MessageList'
import { onUp } from './realtime'
import { previewOf, ReplyBar } from './RowParts'
import { SearchPanel } from './SearchPanel'
import { ThreadPanel } from './ThreadPanel'
import { nameOf, remember } from './people'
import { useChat } from './useChat'

const SNIPPET = '```\n\n```'

type State = { status: 'loading' } | { status: 'missing' } | { status: 'error' } | { status: 'ok'; chat: Conversation }

/** An open chat: header, messages, composer. The address /chats/{id} is the chat, so a reload comes back to it. */
export function ChatPage({ id }: { id: string }) {
  const { me, markRead } = useApp()
  const wide = useWide()
  const [state, setState] = useState<State>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const stale = useRef(false) // the last refresh of a chat already showing failed
  const heading = useRef<HTMLHeadingElement>(null)
  const [panel, setPanel] = useState<{ kind: 'thread'; root: string; target: string } | { kind: 'search' } | null>(null) // one panel beside the chat: a thread (its first message, and what the next reply answers) or the search
  const jumpTo = useRef<((m: Message) => Promise<void>) | null>(null) // set by Thread, which holds the messages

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
    <Link to={inArchive(location.pathname) ? '/archived' : '/'} className="icon-link" aria-label={t('backToChats')}>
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
          {group && <p className="chat-sub">{t('groupMembers', { n: state.chat.members.length })}</p>}
        </div>
        <button type="button" className="avatar avatar-40 btn-secondary icon-btn chat-head-btn" aria-label={t('searchOpen')} aria-expanded={panel?.kind === 'search'} onClick={() => setPanel(panel?.kind === 'search' ? null : { kind: 'search' })}>
          <SearchIcon size={19} />
        </button>
        {group && state.chat.members.some((m) => m.id === me.id && m.role === 'admin') && (
          <Button variant="secondary" size="md" className="chat-details" onClick={() => openModal({ kind: 'group-details', id: state.chat.id })}>
            {t('groupDetails')}
          </Button>
        )}
      </header>
      <Thread id={state.chat.id} title={title} group={group} members={state.chat.members} meId={me.id} wide={wide} onSystem={() => setAttempt((n) => n + 1)} onThread={(root, target = root) => setPanel({ kind: 'thread', root, target })} jumpTo={jumpTo} />
    </main>
    {panel?.kind === 'thread' && <ThreadPanel key={panel.root} chatId={state.chat.id} root={panel.root} target={panel.target} meId={me.id} wide={wide} onTarget={(target) => setPanel({ kind: 'thread', root: panel.root, target })} onClose={() => setPanel(null)} />}
    {panel?.kind === 'search' && (
      <SearchPanel
        chatId={state.chat.id}
        meId={me.id}
        wide={wide}
        onClose={() => setPanel(null)}
        onJump={(m) => {
          if (!wide) setPanel(null) // the sheet covers the chat: close it to show the message
          void jumpTo.current?.(m)
        }}
      />
    )}
    </div>
  )
}

/** The messages and the box to write in. Mounted once the chat itself is known. */
function Thread({ id, title, group, members, meId, wide, onSystem, onThread, jumpTo }: { jumpTo: React.RefObject<((m: Message) => Promise<void>) | null>; id: string; title: string; group: boolean; members: Member[]; meId: string; wide: boolean; onSystem: () => void; onThread: (root: string, target?: string) => void }) {
  const { state, pending, accept, older, loadOlder, send, retryUnsent, deleteUnsent, retry, retryOlder, trim, detached, jump, latest } = useChat(id)
  const [found, setFound] = useState<{ id: string } | null>(null)
  useEffect(() => {
    jumpTo.current = async (m) => {
      if (await jump(m.seq)) setFound({ id: m.id })
    }
  })
  const [text, setText] = useState('')
  const [prompting, setPrompting] = useState(false) // screen 405, once, after a message is sent
  const box = useRef<HTMLTextAreaElement>(null)
  const uploads = useUploads(id, accept)
  const choose = useRef<(() => void) | null>(null)
  const [viewing, setViewing] = useState<string | null>(null)
  const [replyTo, setReplyTo] = useState<Message | null>(null) // the message the next one answers (screen 410)
  const [forwarding, setForwarding] = useState<string | null>(null) // id of the message in the forward picker
  const { chats } = useApp()
  const forwarded = forwarding ? state.messages.find((m) => m.id === forwarding) : undefined
  const actions = {
    // A reply to something already in a thread (depth 2 and more) is written in the thread.
    reply: (mid: string) => {
      const m = state.messages.find((x) => x.id === mid)
      if (!m) return
      if (m.thread_root_id) return onThread(m.thread_root_id, m.id)
      setReplyTo(m)
      box.current?.focus()
    },
    thread: (rootOrId: string) => onThread(rootOrId),
    forward: setForwarding,
  }
  const media = useMemo(() => viewables(state.messages), [state.messages])
  const ok = state.status === 'ok'
  const empty = ok && state.messages.length === 0 && pending.length === 0 && uploads.items.length === 0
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
        <MessageList messages={state.messages} pending={pending} hasMore={state.hasMore} older={older} meId={meId} name={title} group={group} members={members} onOlder={loadOlder} onRetryOlder={retryOlder} onRetryUnsent={retryUnsent} onDeleteUnsent={deleteUnsent} onTrim={trim} onView={setViewing} actions={actions} uploads={uploads.items} onCancelUpload={uploads.cancel} onRetryUpload={uploads.retry} found={found} detached={detached} onLatest={latest} />
      )}
      <UploadTray notice={uploads.notice} onDismiss={uploads.dismiss} onChoose={() => choose.current?.()} />
      {viewing && <MediaViewer items={media} startId={viewing} onClose={() => setViewing(null)} onForward={setForwarding} />}
      {forwarded && <ForwardPicker message={forwarded} chats={chats} onClose={() => setForwarding(null)} onDone={() => setForwarding(null)} />}
      {prompting && <NotifyPrompt meId={meId} onDone={() => setPrompting(false)} />}
      <Composer placeholder={group ? t('messageGroup') : t('messagePlaceholder', { name: title })} value={text} onChange={setText} mentions={members.filter((m) => m.id !== meId)} onSend={(v) => (detached && latest(), send(v, replyTo?.id) && (setReplyTo(null), shouldAsk(meId) && setPrompting(true), true))} disabled={!ok} boxRef={box} bar={replyTo && <ReplyBar name={nameOf(replyTo.sender_id)} text={previewOf(replyTo)} onCancel={() => (setReplyTo(null), box.current?.focus())} />} attach={<AttachMenu onFiles={uploads.add} onSnippet={() => (setText((v) => `${v}${v && !v.endsWith('\n') ? '\n' : ''}${SNIPPET}`), box.current?.focus())} disabled={!ok} chooseRef={choose} />} />
    </>
  )
}
