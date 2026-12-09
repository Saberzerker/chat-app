import { useEffect, useState } from 'react'
import { ApiError, getLinkPreview, type LinkPreview } from '../api/api'
import { t } from '../lang/i18n'
import { cardLink } from './githubLink'

// One answer per link for the whole page. A refusal (private repo, not found) is kept; a busy server or no network is asked again next time.
const seen = new Map<string, Promise<LinkPreview | null>>()
function preview(url: string) {
  let p = seen.get(url)
  if (!p) {
    p = getLinkPreview(url).catch((e) => {
      if (!(e instanceof ApiError) || e.status === 0 || e.status === 429 || e.status >= 500) seen.delete(url)
      return null
    })
    seen.set(url, p)
  }
  return p
}

/** Under a message that holds a GitHub repo, pull request or issue link. Without an answer there is no card and the link stays as it was. */
export function LinkCard({ content }: { content: string }) {
  const url = cardLink(content)
  const [got, setGot] = useState<{ url: string; p: LinkPreview } | null>(null)
  useEffect(() => {
    if (!url) return
    let live = true
    preview(url).then((p) => live && p && setGot({ url, p }))
    return () => void (live = false)
  }, [url])
  if (!url || got?.url !== url) return null
  const { kind, number, repo } = got.p.data
  const label = kind === 'pull' ? t('linkPull', { n: number ?? 0 }) : kind === 'issue' ? t('linkIssue', { n: number ?? 0 }) : t('linkRepo')
  return (
    <a className="link-card" href={url} target="_blank" rel="noopener noreferrer nofollow">
      <span className="link-card-kind">{label}</span>
      <span className="link-card-name" dir="ltr">{repo.full_name}</span>
      {repo.description && <span className="link-card-text">{repo.description}</span>}
      <span className="link-card-meta">
        {repo.language && <span>{repo.language}</span>}
        <span>{t('linkStars', { n: repo.stars })}</span>
      </span>
    </a>
  )
}
