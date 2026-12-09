import { useEffect, useRef, useState } from 'react'
import { ApiError, getConversation, type Conversation, type Member } from '../api/api'
import { useApp } from '../app/context'
import { t } from '../lang/i18n'
import { Avatar } from '../shared/Avatar'
import { Button } from '../shared/Button'
import { BackIcon, Spinner } from '../shared/icons'
import { Link } from '../shared/Link'
import { LoadAlert } from '../shared/LoadAlert'
import { useWide } from '../shared/useMedia'
import { Composer } from './Composer'
import { RepoRoom } from '../rooms/RepoRoom'
import { RoomInvitation } from '../rooms/RoomInvitation'
import { MessageList } from './MessageList'
import { useChat } from './useChat'

type State = { status: 'loading' } | { status: 'missing' } | { status: 'error' } | { status: 'ok'; chat: Conversation }

/** An open chat: header, messages, composer. The address /chats/{id} is the chat, so a reload comes back to it. */
export function ChatPage({ id }: { id: string }) {
  const { me, markRead } = useApp()
  const wide = useWide()
  const [state, setState] = useState<State>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    const ctl = new AbortController()
    getConversation(id, ctl.signal).then(
      (chat) => !ctl.signal.aborted && setState({ status: 'ok', chat }),
      (e) => !ctl.signal.aborted && setState({ status: e instanceof ApiError && (e.status === 404 || e.status === 400) ? 'missing' : 'error' }),
    )
    return () => ctl.abort()
  }, [id, attempt])

  const opened = state.status === 'ok' ? state.chat.id : null
  useEffect(() => heading.current?.focus({ preventScroll: true }), [opened]) // a new page: tell screen readers
  useEffect(() => (opened ? markRead(opened) : undefined), [opened, markRead]) // opening a chat clears its unread count on this screen

  const back = !wide && (
    <Link to="/" className="icon-link" aria-label={t('backToChats')}>
      <BackIcon size={22} />
    </Link>
  )

  const missingPage = (
    <main className="chat-page">
      <header className="chat-head">{back}</header>
      <div className="chat-body">
        <LoadAlert text={t('chatMissing')} />
      </div>
    </main>
  )
  if (state.status === 'missing') {
    // Not your chat: if it is a repo room (a link someone shared) you see its invitation, else the chat is not there.
    const reload = () => {
      setState({ status: 'loading' })
      setAttempt((n) => n + 1)
    }
    return <RoomInvitation id={id} back={back} onMember={reload} missing={missingPage} />
  }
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
              text={t('chatLoadFailed')}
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
  const other = state.chat.members.find((m) => m.id !== me.id) ?? state.chat.members[0]
  if (state.chat.type === 'repo' && state.chat.repo) {
    // A repo room: the repo's views beside the chat. The room's chat is named after the repo.
    const room = { ...other, display_name: `${state.chat.repo.owner}/${state.chat.repo.name}` }
    return <RepoRoom room={state.chat} back={back} chat={<Thread id={state.chat.id} other={room} meId={me.id} wide={wide} />} />
  }
  return (
    <main className="chat-page">
      <header className="chat-head">
        {back}
        <Avatar name={other.display_name} size={36} className="avatar-other" />
        <h1 ref={heading} tabIndex={-1} className="chat-name" title={other.display_name}>
          <bdi>{other.display_name}</bdi>
        </h1>
      </header>
      <Thread id={state.chat.id} other={other} meId={me.id} wide={wide} />
    </main>
  )
}

/** The messages and the box to write in. Mounted once the chat itself is known. */
function Thread({ id, other, meId, wide }: { id: string; other: Member; meId: string; wide: boolean }) {
  const { state, pending, older, loadOlder, send, retryUnsent, deleteUnsent, retry, retryOlder, trim } = useChat(id)
  const [text, setText] = useState('')
  const box = useRef<HTMLTextAreaElement>(null)
  const ok = state.status === 'ok'
  const empty = ok && state.messages.length === 0 && pending.length === 0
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
          <Avatar name={other.display_name} size={wide ? 80 : 72} className="avatar-other" />
          <div className="chat-start-name">
            <bdi>{other.display_name}</bdi>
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
        <MessageList messages={state.messages} pending={pending} hasMore={state.hasMore} older={older} meId={meId} name={other.display_name} onOlder={loadOlder} onRetryOlder={retryOlder} onRetryUnsent={retryUnsent} onDeleteUnsent={deleteUnsent} onTrim={trim} />
      )}
      <Composer name={other.display_name} value={text} onChange={setText} onSend={send} disabled={!ok} boxRef={box} />
    </>
  )
}
