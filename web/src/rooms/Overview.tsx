import { t } from '../lang/i18n'
import { getOverview, type Release, type RoomRepo } from './api'
import { agoSince } from './format'
import { RepoCard } from './RepoCard'
import { TabState } from './TabState'

import { gh } from './tabs'
import { useLoad } from './useLoad'

/** Screen 505: the repo's own facts, its newest release and its README (shown as text: never as HTML). */
export function Overview({ repo }: { repo: RoomRepo }) {
  const l = useLoad((s) => getOverview(repo, s), `overview:${repo.owner}/${repo.name}`)
  const o = l.data
  return (
    <TabState loading={l.loading} error={l.error} hasData={!!o} fresh={l.fresh} busy={l.busy} onRetry={l.retry}>
      {o && (
        <>
          <RepoCard repo={o.repo} />
          <dl className="room-facts">
            <div>
              <dt className="visually-hidden">{t('roomOverview')}</dt>
              <dd>{o.branches_truncated ? t('repoBranchesMore', { n: o.branches.length }) : t('repoBranches', { n: o.branches.length })}</dd>
            </div>
            {o.repo.archived && (
              <div>
                <dd>{t('repoArchived')}</dd>
              </div>
            )}
            {o.repo.license && (
              <div>
                <dd>{o.repo.license}</dd>
              </div>
            )}
          </dl>
          {o.releases[0] && <Latest release={o.releases[0]} />}
          <h3 className="room-heading">{t('repoReadme')}</h3>
          {o.readme ? (
            <>
              <pre className="room-readme" dir="auto">{o.readme.text}</pre>
              {o.readme.truncated && <p className="muted room-note">{t('repoCut')}</p>}
            </>
          ) : (
            <p className="muted room-note">{t('repoNoReadme')}</p>
          )}
        </>
      )}
    </TabState>
  )
}

function Latest({ release }: { release: Release }) {
  const url = gh(release.html_url)
  const body = (
    <>
      <span className="room-row-main">
        <span className="room-row-title">
          <bdi>{release.name || release.tag}</bdi>
        </span>
        <span className="room-row-sub">
          {t('repoLatestRelease')} · <bdi dir="ltr" className="mono">{release.tag}</bdi>
          {release.published_at && ` · ${agoSince(release.published_at)}`}
        </span>
      </span>
    </>
  )
  return url ? (
    <a className="row room-row" href={url} target="_blank" rel="noopener noreferrer">
      {body}
    </a>
  ) : (
    <div className="row room-row">{body}</div>
  )
}
