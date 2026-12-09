import { useState, type ReactNode } from 'react'
import { useApp } from '../app/context'
import { t } from '../lang/i18n'
import { Button } from '../shared/Button'
import { Avatar } from '../shared/Avatar'
import { getIssues, getPulls, type Issue, type Label, type Pull, type RoomRepo } from './api'
import { agoSince } from './format'
import { TabState } from './TabState'
import { gh } from './tabs'
import { usePaged } from './useLoad'

function Chips<K extends string>({ value, options, onPick }: { value: K; options: { id: K; label: string }[]; onPick: (k: K) => void }) {
  return (
    <div className="room-chips">
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={o.id === value} className={o.id === value ? 'chip room-chip is-on' : 'chip room-chip'} onClick={() => onPick(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

function Row({ url, children }: { url: string | null; children: ReactNode }) {
  const href = gh(url)
  return href ? (
    <a className="row room-row" href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  ) : (
    <div className="row room-row">{children}</div>
  )
}

function Labels({ labels }: { labels: Label[] }) {
  return (
    <>
      {labels.map((l) => (
        <span key={l.name} className="room-label">
          <bdi>{l.name}</bdi>
        </span>
      ))}
    </>
  )
}

function More({ more, onMore }: { more: 'idle' | 'busy' | 'failed'; onMore: () => void }) {
  return (
    <div className="room-more">
      {more === 'failed' && <p className="muted room-note">{t('loadMoreFailed')}</p>}
      <Button variant="secondary" size="md" aria-disabled={more === 'busy' || undefined} onClick={() => more !== 'busy' && onMore()}>
        {t('loadMore')}
      </Button>
    </div>
  )
}

type PullFilter = 'open' | 'merged' | 'closed'
/** Screen 507: open, merged and closed pull requests. Merged and Closed are one answer from GitHub, told apart here. */
export function Pulls({ repo }: { repo: RoomRepo }) {
  const [f, setF] = useState<PullFilter>('open')
  const state = f === 'open' ? 'open' : 'closed'
  const l = usePaged<Pull>(async (cursor, signal) => {
    const page = cursor ? Number(cursor) : 1
    const r = await getPulls(repo, state, page, signal)
    return { items: r.data.items, next: r.data.has_more ? String(page + 1) : null, fresh: { stale: r.stale, age: r.age_seconds } }
  }, `pulls:${repo.owner}/${repo.name}:${state}`)
  const rows = l.items.filter((p) => f === 'open' || (f === 'merged') === p.merged)
  return (
    <>
      <Chips value={f} onPick={setF} options={[{ id: 'open', label: t('pullsOpen') }, { id: 'merged', label: t('pullsMerged') }, { id: 'closed', label: t('pullsClosed') }]} />
      <TabState loading={l.loading} error={l.error} hasData={l.items.length > 0 || (!l.loading && l.error === null)} fresh={l.fresh} busy={l.busy} onRetry={l.retry}>
        <ul className="room-list">
          {rows.map((p) => (
            <li key={p.number}>
              <Row url={p.html_url}>
                <Avatar name={p.author ?? '?'} size={32} className="avatar-other" />
                <span className="room-row-main">
                  <span className="room-row-title">
                    <bdi>{p.title}</bdi>
                  </span>
                  <span className="room-row-sub">
                    <bdi dir="ltr" className="mono">#{p.number}</bdi> · <bdi>{p.author ?? ''}</bdi> · {agoSince(p.updated_at)}
                    <Labels labels={p.labels} />
                  </span>
                </span>
                <span className={p.merged ? 'room-state room-state--merged' : p.state === 'open' && !p.draft ? 'room-state room-state--open' : 'room-state'}>
                  {p.merged ? t('pullsMerged') : p.draft ? t('pullDraft') : p.state === 'open' ? t('pullsOpen') : t('pullsClosed')}
                </span>
              </Row>
            </li>
          ))}
        </ul>
        {rows.length === 0 && !l.hasMore && <p className="muted room-note">{t('pullsEmpty')}</p>}
        {l.hasMore && <More more={l.more} onMore={l.loadMore} />}
      </TabState>
    </>
  )
}

type IssueFilter = 'open' | 'closed' | 'mine'
/** Screen 508: open and closed issues, and the open ones you wrote (only for people with a GitHub login). */
export function Issues({ repo }: { repo: RoomRepo }) {
  const { me } = useApp()
  const login = me.github_username?.toLowerCase() ?? null
  const [f, setF] = useState<IssueFilter>('open')
  const state = f === 'closed' ? 'closed' : 'open'
  const l = usePaged<Issue>(async (cursor, signal) => {
    const page = cursor ? Number(cursor) : 1
    const r = await getIssues(repo, state, page, signal)
    return { items: r.data.items, next: r.data.has_more ? String(page + 1) : null, fresh: { stale: r.stale, age: r.age_seconds } }
  }, `issues:${repo.owner}/${repo.name}:${state}`)
  const rows = f === 'mine' ? l.items.filter((i) => i.author?.toLowerCase() === login) : l.items
  const options: { id: IssueFilter; label: string }[] = [{ id: 'open', label: t('issuesOpen') }, { id: 'closed', label: t('issuesClosed') }]
  if (login) options.push({ id: 'mine', label: t('issuesMine') })
  return (
    <>
      <Chips value={f} onPick={setF} options={options} />
      <TabState loading={l.loading} error={l.error} hasData={l.items.length > 0 || (!l.loading && l.error === null)} fresh={l.fresh} busy={l.busy} onRetry={l.retry}>
        <ul className="room-list">
          {rows.map((i) => (
            <li key={i.number}>
              <Row url={i.html_url}>
                <span className="room-row-main">
                  <span className="room-row-title">
                    <bdi>{i.title}</bdi>
                  </span>
                  <span className="room-row-sub">
                    <bdi dir="ltr" className="mono">#{i.number}</bdi> · <bdi>{i.author ?? ''}</bdi> · {agoSince(i.updated_at)}
                    {i.comments > 0 && <> · {t('issueComments', { n: i.comments })}</>}
                    <Labels labels={i.labels} />
                  </span>
                </span>
              </Row>
            </li>
          ))}
        </ul>
        {rows.length === 0 && !l.hasMore && <p className="muted room-note">{t('issuesEmpty')}</p>}
        {l.hasMore && <More more={l.more} onMore={l.loadMore} />}
      </TabState>
    </>
  )
}
