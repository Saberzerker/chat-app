import { useEffect, useRef, useState } from 'react'
import { ApiError, getConversation, type Conversation } from '../api/api'
import { useApp } from '../app/context'
import { t } from '../lang/i18n'
import { Avatar } from '../shared/Avatar'
import { Button } from '../shared/Button'
import { AlertIcon, BackIcon, Spinner } from '../shared/icons'
import { Link } from '../shared/Link'
import { useWide } from '../shared/useMedia'

type State = { status: 'loading' } | { status: 'missing' } | { status: 'error' } | { status: 'ok'; chat: Conversation }

/**
 * An open chat. S2-7 shows only the other person's name; S2-8 builds the messages and the composer here.
 * The address /chats/{id} is the chat, so a reload comes back to it.
 */
export function ChatPage({ id }: { id: string }) {
  const { me } = useApp()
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
            <div role="alert" className="alert">
              <AlertIcon />
              <div className="alert-body">
                <div className="alert-text">{state.status === 'missing' ? t('chatMissing') : t('chatLoadFailed')}</div>
                {state.status === 'error' && (
                  <Button variant="secondary" size="md" className="nc-btn" onClick={() => {
                      setState({ status: 'loading' })
                      setAttempt(attempt + 1)
                    }}>
                    {t('retry')}
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>
      </main>
    )
  }
  const other = state.chat.members.find((m) => m.id !== me.id) ?? state.chat.members[0]
  return (
    <main className="chat-page">
      <header className="chat-head">
        {back}
        <Avatar name={other.display_name} size={38} className="avatar-other" />
        <h1 ref={heading} tabIndex={-1} className="chat-name" title={other.display_name}>
          <bdi>{other.display_name}</bdi>
        </h1>
      </header>
      <div className="chat-body" />
    </main>
  )
}
