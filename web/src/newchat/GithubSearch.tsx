import { useEffect, useState } from 'react'
import { searchGithub, type GitHubPerson, type User } from '../api/api'
import { APP_NAME } from '../app-name'
import { t } from '../lang/i18n'
import { Avatar } from '../shared/Avatar'
import { Button } from '../shared/Button'

const LOGIN = /^[A-Za-z0-9-]{2,39}$/

/** People on GitHub matching the search: message the ones already here, copy an invite for the rest. Empty unless signed in with GitHub. */
export function GithubSearch({ query, onMessage }: { query: string; onMessage: (u: User) => void }) {
  const q = query.trim()
  const ok = LOGIN.test(q)
  const [res, setRes] = useState<{ q: string; items: GitHubPerson[] }>({ q: '', items: [] })
  const [copied, setCopied] = useState('')
  useEffect(() => {
    if (!ok) return
    const ctl = new AbortController()
    const timer = setTimeout(() => searchGithub(q, ctl.signal).then((items) => setRes({ q, items }), () => {}), 400) // GitHub search is rate limited: wait for typing to stop
    return () => {
      clearTimeout(timer)
      ctl.abort()
    }
  }, [q, ok])
  const items = ok && res.q === q ? res.items : []
  if (!items.length) return null

  async function invite(login: string) {
    try {
      await navigator.clipboard.writeText(t('githubInviteText', { app: APP_NAME, url: location.origin }))
      setCopied(login)
    } catch {
      setCopied('')
    }
  }

  return (
    <>
      <h3 className="nc-heading">{t('onGithub')}</h3>
      <ul className="nc-list" aria-label={t('onGithub')}>
        {items.map((p) => (
          <li key={p.login} className="row nc-row">
            <Avatar name={p.login} src={p.on_app?.avatar_path ?? p.avatar_url} size={38} className="avatar-other" />
            <span className="nc-who">
              <bdi className="nc-name">{p.on_app?.display_name ?? p.login}</bdi>
              <span className="nc-user mono">@{p.login}</span>
            </span>
            {p.on_app ? (
              <Button variant="primary" size="md" onClick={() => onMessage(p.on_app!)}>
                {t('messageButton')}
              </Button>
            ) : (
              <Button variant="secondary" size="md" aria-live="polite" onClick={() => void invite(p.login)}>
                {copied === p.login ? t('copied') : t('githubInvite')}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </>
  )
}
