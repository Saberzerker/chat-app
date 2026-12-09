import { useEffect, useState, type ReactNode } from 'react'
import { ApiError } from '../api/api'
import { useApp } from '../app/context'
import { onJoinRequest, onUp } from '../chats/realtime'
import { t } from '../lang/i18n'
import { Button } from '../shared/Button'
import { Spinner } from '../shared/icons'
import { LoadAlert } from '../shared/LoadAlert'
import { askToJoin, getRoomPreview, previewRepo, withdrawJoinRequest, type RepoMeta, type RoomPreview } from './api'
import { RepoCard } from './RepoCard'
import './rooms.css'

type State = { status: 'loading' } | { status: 'missing' } | { status: 'error' } | { status: 'ok'; pre: RoomPreview }
type Problem = 'limit' | 'ask' | 'withdraw'

/**
 * Screens 510-512: what a person who is not in a repo room sees (the page of a link they opened): the repo and Ask to join.
 * Nothing from the chat. When an admin approves, the preview says is_member and `onMember` opens the room, live.
 */
export function RoomInvitation({ id, back, onMember, missing }: { id: string; back: ReactNode; onMember: () => void; missing: ReactNode }) {
  const { reloadChats } = useApp()
  const [state, setState] = useState<State>({ status: 'loading' })
  const [repo, setRepo] = useState<RepoMeta | null>(null)
  const [tries, setTries] = useState(0)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<Problem | null>(null)

  useEffect(() => {
    const ctl = new AbortController()
    getRoomPreview(id, ctl.signal).then(
      (pre) => !ctl.signal.aborted && setState({ status: 'ok', pre }),
      (e) => !ctl.signal.aborted && setState((p) => (p.status === 'ok' ? p : { status: e instanceof ApiError && (e.status === 404 || e.status === 400) ? 'missing' : 'error' })),
    )
    return () => ctl.abort()
  }, [id, tries])

  // Live: the decision arrives as an event; after a reconnect ask again for what was missed.
  useEffect(() => {
    const bump = () => setTries((n) => n + 1)
    const off = onJoinRequest((e) => {
      if (e.conversation_id !== id) return
      if (e.status === 'approved') reloadChats()
      bump()
    })
    const up = onUp(bump)
    return () => (off(), up())
  }, [id, reloadChats])

  const pre = state.status === 'ok' ? state.pre : null
  const member = pre?.is_member === true
  useEffect(() => {
    if (member) onMember()
  }, [member, onMember])

  // The repo's public card, best effort: the name alone is enough when GitHub does not answer.
  const owner = pre?.repo.owner
  const name = pre?.repo.name
  useEffect(() => {
    if (!owner || !name) return
    const ctl = new AbortController()
    previewRepo(`https://github.com/${owner}/${name}`, ctl.signal).then(
      (r) => setRepo(r.data.repo),
      () => {},
    )
    return () => ctl.abort()
  }, [owner, name])

  async function act(run: () => Promise<void>, fail: Problem) {
    if (busy) return
    setBusy(true)
    setProblem(null)
    try {
      await run()
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setTries((n) => n + 1) // you are in already: the next preview says so
      else setProblem(e instanceof ApiError && e.status === 429 ? 'limit' : fail)
    } finally {
      setBusy(false)
    }
  }
  const ask = () =>
    act(async () => {
      const r = await askToJoin(id)
      setState((p) => (p.status === 'ok' ? { status: 'ok', pre: { ...p.pre, request_status: 'pending', request_id: r.id } } : p))
    }, 'ask')
  const withdraw = () =>
    act(async () => {
      await withdrawJoinRequest(id, pre!.request_id!)
      setState((p) => (p.status === 'ok' ? { status: 'ok', pre: { ...p.pre, request_status: 'none', request_id: undefined } } : p))
    }, 'withdraw')

  if (state.status === 'missing') return <>{missing}</>
  return (
    <main className="chat-page" aria-busy={state.status === 'loading'}>
      <header className="chat-head">
        {back}
        <h1 className="chat-name">{t('invitationTitle')}</h1>
      </header>
      <div className="chat-body room-invite">
        {state.status === 'loading' && (
          <p className="nc-loading" role="status">
            <Spinner size={18} />
            {t('loading')}
          </p>
        )}
        {state.status === 'error' && <LoadAlert text={t('chatLoadFailed')} onRetry={() => setTries((n) => n + 1)} />}
        {pre && (
          <div className="room-invite-card">
            <p className="room-intro">{t('invitedTo')}</p>
            {repo ? (
              <RepoCard repo={repo} />
            ) : (
              <h2 className="room-invite-name mono" dir="ltr">
                {pre.repo.owner}/{pre.repo.name}
              </h2>
            )}
            <div role="status" className="room-status">
              {pre.request_status === 'pending' && <span className="room-ok">{t('requestSent')}</span>}
            </div>
            <p className="room-intro">{pre.request_status === 'pending' ? t('requestSentHelp') : t('askHelp')}</p>
            {pre.request_status === 'declined' && pre.can_ask_again_at && (
              <p className="room-bad">{t('requestDeclined', { date: new Intl.DateTimeFormat(`${document.documentElement.lang || 'en'}-u-nu-latn`, { dateStyle: 'medium' }).format(new Date(pre.can_ask_again_at)) })}</p>
            )}
            {problem && <LoadAlert text={problem === 'limit' ? t('askLimit') : problem === 'ask' ? t('askFailed') : t('withdrawFailed')} />}
            <div className="room-actions room-actions--start">
              {/* aria-disabled, not disabled, so focus stays where the person pressed */}
              <Button variant="primary" size="md" aria-disabled={busy || pre.request_status !== 'none' || undefined} aria-busy={busy || undefined} onClick={() => pre.request_status === 'none' && void ask()}>
                {pre.request_status === 'pending' ? t('requestSent') : t('askToJoin')}
              </Button>
              {pre.request_status === 'pending' && pre.request_id && (
                <Button variant="secondary" size="md" onClick={() => void withdraw()}>
                  {t('withdrawRequest')}
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    </main>
  )
}
