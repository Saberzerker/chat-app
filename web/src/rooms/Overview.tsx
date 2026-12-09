import type { ReactNode } from 'react'
import { t } from '../lang/i18n'
import { Avatar } from '../shared/Avatar'
import { rowTime } from '../chats/format'
import { sentence } from './Activity'
import { getActivity, getBuilds, getOverview, getPulls, type Build, type Overview as Facts, type Pull, type Release, type RoomRepo } from './api'
import { agoSince } from './format'
import { RepoCard } from './RepoCard'
import { TabState } from './TabState'
import { gh } from './tabs'
import { useLoad } from './useLoad'

type Ci = 'passing' | 'failing' | 'running' | null
const FAILED = new Set(['failure', 'timed_out', 'cancelled', 'startup_failure', 'action_required'])
/** A pull's CI: the newest run on its head branch (runs come newest first). shortcut: matches by branch name only, so a fork's same-named branch can mix in; ask the server for per-PR checks if that matters. */
export function ciOf(p: Pull, builds: Build[]): Ci {
  const b = builds.find((x) => x.branch === p.head_branch)
  if (!b) return null
  if (b.status !== 'completed') return 'running'
  return b.conclusion === 'success' ? 'passing' : FAILED.has(b.conclusion ?? '') ? 'failing' : null
}

/** Screen 505: the open pull requests first (one featured with its progress), then what happened lately. With no open
 *  pull requests: the repo's own facts and a folded README (shown as text: never as HTML). */
export function Overview({ repo, chatId }: { repo: RoomRepo; chatId: string }) {
  const key = `${repo.owner}/${repo.name}`
  const l = useLoad((s) => getOverview(repo, s), `overview:${key}`)
  const pl = useLoad((s) => getPulls(repo, 'open', 1, s), `overview-pulls:${key}`)
  const bl = useLoad((s) => getBuilds(repo, s), `overview-builds:${key}`) // optional: without it the CI pieces stay out
  const al = useLoad((s) => getActivity(chatId, null, s).then((data) => ({ data, fetched_at: '', age_seconds: 0, stale: false })), `overview-activity:${chatId}`)
  const o = l.data
  const page = pl.data
  const fresh = l.fresh.stale ? l.fresh : pl.fresh
  const retry = () => [l, pl, bl, al].forEach((x) => x.retry())
  return (
    <TabState loading={l.loading || pl.loading} error={l.error ?? pl.error} hasData={!!o && !!page} fresh={fresh} busy={l.busy || pl.busy} onRetry={retry}>
      {o && page && (page.items.length > 0 ? <Pulls pulls={page.items} more={page.has_more} builds={bl.data?.items ?? null} /> : <Quiet o={o} />)}
      {o && page && al.data && al.data.items.length > 0 && (
        <section aria-label={t('ovRecent')}>
          <h3 className="ov-recent-head">
            {t('ovRecent')}
          </h3>
          <ul className="room-list">
            {al.data.items.slice(0, 4).map((i) => (
              <li key={i.id} className="ov-event">
                <span className={`ov-dot ov-dot--${i.action === 'success' || i.action === 'merged' ? 'passing' : i.action === 'failure' || i.action === 'timed_out' ? 'failing' : 'waiting'}`} aria-hidden="true" />
                <span className="ov-grow">
                  {sentence(i)}: <bdi>{i.title}</bdi>
                </span>
                <time className="ov-time" dateTime={i.happened_at}>
                  {rowTime(new Date(i.happened_at))}
                </time>
              </li>
            ))}
          </ul>
        </section>
      )}
    </TabState>
  )
}

const CI_LABEL = { passing: 'ciPassing', failing: 'ciFailing', running: 'ciRunning' } as const

function Pulls({ pulls, more, builds }: { pulls: Pull[]; more: boolean; builds: Build[] | null }) {
  const ci = (p: Pull) => (builds ? ciOf(p, builds) : null)
  const [top, ...rest] = [...pulls].sort((a, b) => b.updated_at.localeCompare(a.updated_at))
  const count = (c: Ci) => pulls.filter((p) => ci(p) === c).length
  const summary = (['passing', 'failing', 'running'] as const).filter((c) => count(c) > 0)
  return (
    <>
      <header className="ov-head">
        <h2 className="ov-count">{more ? t('ovOpenMore', { n: pulls.length }) : t('ovOpen', { n: pulls.length })}</h2>
        {summary.length > 0 && (
          <p className="ov-summary">
            {summary.map((c, i) => (
              <span key={c}>
                {i > 0 && ', '}
                <span className={`ov-${c}`}>{t(`ovSum_${c}`, { n: count(c) })}</span>
              </span>
            ))}
          </p>
        )}
      </header>
      <Featured p={top} ci={ci(top)} known={!!builds} />
      {rest.length > 0 && (
        <ul className="room-list ov-list">
          {rest.map((p) => {
            const c = ci(p)
            return (
              <li key={p.number}>
                <Link url={p.html_url} className="row ov-row">
                  <span className="ov-num" dir="ltr">
                    #{p.number}
                  </span>
                  <span className="ov-grow">
                    <span className="ov-title">
                      <bdi>{p.title}</bdi>
                    </span>
                    {p.author && (
                      <span className="ov-who">
                        <Avatar name={p.author} src={p.avatar_url} size={24} className="avatar-other ov-avatar" />
                        <bdi>{p.author}</bdi>
                      </span>
                    )}
                  </span>
                  {p.draft ? <span className="ov-state ov-muted">{t('ovDraft')}</span> : c && <span className={`ov-state ov-${c}`}>{t(CI_LABEL[c])}</span>}
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}

/** The featured pull: Opened, CI, Review, Merge. Review counts are not known, so Review is "waiting" once CI passed. */
function Featured({ p, ci, known }: { p: Pull; ci: Ci; known: boolean }) {
  const ciStep = ci === 'passing' ? 'done' : ci === 'failing' ? 'failed' : ci === 'running' ? 'now' : 'todo'
  const review = p.draft ? 'todo' : ci === 'passing' || (known && ci === null) ? 'now' : 'todo'
  const state = p.draft ? (['ovDraft', 'muted'] as const) : ci === 'failing' ? (['ciFailing', 'failing'] as const) : ci === 'running' ? (['ciRunning', 'waiting'] as const) : (['ovWaitingReview', 'waiting'] as const)
  const steps = [
    ['done', t('ovOpened')],
    [ciStep, ci === 'failing' ? t('ovCiFailed') : ci === 'running' ? t('ciRunning') : t('ovCiPassed')],
    [review, t('ovReview')],
    ['todo', t('ovMerge')],
  ] as const
  return (
    <Link url={p.html_url} className="ov-card">
      <span className="ov-card-top">
        <span className="ov-card-num" dir="ltr">
          #{p.number}
        </span>
        <span className={`ov-state ov-${state[1]}`}>{t(state[0])}</span>
      </span>
      <span className="ov-card-title">
        <bdi>{p.title}</bdi>
      </span>
      <span className="ov-steps" aria-hidden="true">
        {steps.map(([s], i) => (
          <span key={i} className={`ov-step ov-step--${s}`} />
        ))}
      </span>
      <span className="ov-step-names">
        {steps.map(([s, name], i) => (
          <span key={i} className={s === 'now' ? 'ov-waiting' : s === 'failed' ? 'ov-failing' : undefined}>
            {name}
            {s === 'done' && <span className="visually-hidden"> {t('ovDone')}</span>}
          </span>
        ))}
      </span>
      <span className="ov-stats">
        <span>
          <span className="ov-stat">{agoSince(p.updated_at)}</span>
          <span className="ov-stat-name">{t('ovLastUpdate')}</span>
        </span>
        <span>
          <span className="ov-stat">{agoSince(p.created_at)}</span>
          <span className="ov-stat-name">{t('ovOpenedAt')}</span>
        </span>
        {p.author && (
          <span>
            <span className="ov-stat">
              <bdi>{p.author}</bdi>
            </span>
            <span className="ov-stat-name">{t('ovAuthor')}</span>
          </span>
        )}
      </span>
    </Link>
  )
}

function Link({ url, className, children }: { url: string | null; className: string; children: ReactNode }) {
  const href = gh(url)
  return href ? (
    <a className={className} href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  ) : (
    <div className={className}>{children}</div>
  )
}

/** No open pull requests: the repo's facts, newest release, and its README folded away. */
function Quiet({ o }: { o: Facts }) {
  return (
    <>
      <header className="ov-head">
        <h2 className="ov-count">{t('ovNoOpen')}</h2>
      </header>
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
      {o.readme ? (
        <details className="ov-readme">
          <summary className="room-heading">{t('repoReadme')}</summary>
          <pre className="room-readme" dir="auto">
            {o.readme.text}
          </pre>
          {o.readme.truncated && <p className="muted room-note">{t('repoCut')}</p>}
        </details>
      ) : (
        <p className="muted room-note">{t('repoNoReadme')}</p>
      )}
    </>
  )
}

function Latest({ release }: { release: Release }) {
  return (
    <Link url={release.html_url} className="row room-row">
      <span className="room-row-main">
        <span className="room-row-title">
          <bdi>{release.name || release.tag}</bdi>
        </span>
        <span className="room-row-sub">
          {t('repoLatestRelease')} · <bdi dir="ltr" className="mono">{release.tag}</bdi>
          {release.published_at && ` · ${agoSince(release.published_at)}`}
        </span>
      </span>
    </Link>
  )
}
