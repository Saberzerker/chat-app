import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../api/api'
import { useApp } from '../app/context'
import { closeModal, replaceModal } from '../app/route'
import { t } from '../lang/i18n'
import { Button } from '../shared/Button'
import { SearchIcon, Spinner } from '../shared/icons'
import { LoadAlert } from '../shared/LoadAlert'
import { Modal } from '../shared/Modal'
import { useWide } from '../shared/useMedia'
import { createRepoRoom, previewRepo, type RepoMeta } from './api'
import { RepoCard } from './RepoCard'
import './rooms.css'

export const CHECK_DELAY_MS = 500
type Answer = { status: 'found'; repo: RepoMeta } | { status: 'missing' } | { status: 'failed'; busy: boolean }
type Problem = 'limit' | 'failed'

const missing = (e: unknown) => e instanceof ApiError && (e.status === 404 || e.status === 400)

/** Screens 503 and 513: paste a public repo link, see the repo, create the room. */
export function NewRepoRoom() {
  const wide = useWide()
  const { reloadChats } = useApp()
  const [text, setText] = useState('')
  const [answer, setAnswer] = useState<{ url: string; a: Answer } | null>(null) // belongs to one link: never shown for another
  const [attempt, setAttempt] = useState(0)
  const [editing, setEditing] = useState(false) // "Edit the link" after a not-found answer
  const [creating, setCreating] = useState(false)
  const [problem, setProblem] = useState<Problem | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const pressing = useRef(false)
  const url = text.trim()
  const now = answer?.url === url ? answer.a : null

  useEffect(() => {
    if (!url) return
    const ctl = new AbortController()
    const timer = setTimeout(() => {
      previewRepo(url, ctl.signal).then(
        (r) => setAnswer({ url, a: { status: 'found', repo: r.data.repo } }),
        (e) => !ctl.signal.aborted && setAnswer({ url, a: missing(e) ? { status: 'missing' } : { status: 'failed', busy: e instanceof ApiError && e.status >= 429 } }),
      )
    }, CHECK_DELAY_MS)
    return () => {
      clearTimeout(timer)
      ctl.abort()
    }
  }, [url, attempt])

  useEffect(() => {
    if (editing) input.current?.focus()
  }, [editing])

  async function create() {
    if (pressing.current || now?.status !== 'found') return
    pressing.current = true
    setCreating(true)
    setProblem(null)
    try {
      const chat = await createRepoRoom(url)
      reloadChats()
      replaceModal({ kind: 'invite-link', id: chat.id, name: now.repo.full_name })
    } catch (e) {
      if (missing(e)) setAnswer({ url, a: { status: 'missing' } })
      else setProblem(e instanceof ApiError && e.status === 429 ? 'limit' : 'failed')
      setCreating(false)
    } finally {
      pressing.current = false
    }
  }

  const retry = () => {
    setAnswer(null)
    setAttempt(attempt + 1)
  }
  const notFound = now?.status === 'missing'

  return (
    <Modal variant={wide ? 'dialog' : 'sheet'} title={t('newRepoRoom')} onClose={closeModal}>
      {notFound && !editing ? (
        <div className="room-missing">
          <span className="nc-empty-icon">
            <SearchIcon size={26} />
          </span>
          <h3 className="nc-empty-title">{t('repoNotFoundTitle')}</h3>
          <bdi className="mono room-missing-url" dir="ltr">{url}</bdi>
          <p className="muted">{t('repoNotFoundHelp')}</p>
          <div className="room-actions">
            <Button variant="primary" size="md" data-autofocus onClick={() => setEditing(true)}>
              {t('editLink')}
            </Button>
            <Button variant="secondary" size="md" onClick={closeModal}>
              {t('close')}
            </Button>
          </div>
        </div>
      ) : (
        <form
          className="room-form"
          onSubmit={(e) => {
            e.preventDefault()
            void create()
          }}
        >
          <p className="room-intro">{t('newRepoRoomIntro')}</p>
          <label className="room-field">
            <span className="label">{t('repoLink')}</span>
            <input
              ref={input}
              data-autofocus
              className="input room-input mono"
              dir="ltr"
              inputMode="url"
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              maxLength={2048}
              placeholder={t('repoLinkPlaceholder')}
              aria-invalid={notFound || undefined}
              value={text}
              onChange={(e) => {
                setText(e.target.value)
                setEditing(false)
                setProblem(null)
              }}
            />
          </label>
          <div role="status" className="room-status">
            {url && !now && (
              <span className="room-checking">
                <Spinner size={14} />
                {t('repoChecking')}
              </span>
            )}
            {now?.status === 'found' && <span className="room-ok">{t('repoFound')}</span>}
            {notFound && <span className="room-bad">{t('repoNotFoundTitle')}</span>}
          </div>
          {now?.status === 'found' && <RepoCard repo={now.repo} />}
          {now?.status === 'failed' && <LoadAlert text={now.busy ? t('repoBusy') : t('repoCheckFailed')} onRetry={retry} />}
          {problem && <LoadAlert text={problem === 'limit' ? t('createRoomLimit') : t('createRoomFailed')} onRetry={problem === 'failed' ? () => void create() : undefined} />}
          <div className="room-actions">
            <Button variant="secondary" size="md" onClick={closeModal}>
              {t('cancel')}
            </Button>
            {/* aria-disabled, not disabled: a focused button that turns disabled drops focus out of the dialog */}
            <Button type="submit" variant="primary" size="md" className="room-create" aria-disabled={creating || now?.status !== 'found' || undefined} aria-busy={creating || undefined} icon={creating ? <Spinner /> : undefined}>
              {t('createRoom')}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  )
}
