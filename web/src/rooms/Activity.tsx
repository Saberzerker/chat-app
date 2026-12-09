import { useState } from 'react'
import { t, type LabelKey } from '../lang/i18n'
import { Button } from '../shared/Button'
import { clock, dayLabel } from '../chats/format'
import { getActivity, refreshRoom, type ActivityItem } from './api'
import { agoSince } from './format'
import { TabState } from './TabState'
import { gh } from './tabs'
import { usePaged } from './useLoad'

const KIND: Record<string, LabelKey> = { pr: 'kindPr', issue: 'kindIssue', branch: 'kindBranch', build: 'kindBuild', release: 'kindRelease' }
const ACTION: Record<string, LabelKey> = { opened: 'actOpened', merged: 'actMerged', closed: 'actClosed', created: 'actCreated', published: 'actPublished', success: 'actSuccess', failure: 'actFailure', timed_out: 'actTimedOut', cancelled: 'actCancelled' }
export const sentence = (i: ActivityItem) => `${KIND[i.kind] ? t(KIND[i.kind]) : i.kind} ${ACTION[i.action] ? t(ACTION[i.action]) : i.action}`

/** Screen 509: what happened in the repo, newest first, by day. This comes from our server, which checks GitHub every few minutes. */
export function Activity({ chatId }: { chatId: string }) {
  const [round, setRound] = useState(0) // a refresh that found something reloads the list
  const [note, setNote] = useState<'idle' | 'busy' | 'soon' | 'failed'>('idle')
  const [state, setState] = useState<{ unavailable: boolean; checked: string | null }>({ unavailable: false, checked: null })
  const l = usePaged<ActivityItem>(async (cursor, signal) => {
    const r = await getActivity(chatId, cursor, signal)
    setState({ unavailable: r.unavailable, checked: r.checked_at })
    return { items: r.items, next: r.next_before, fresh: { stale: false, age: 0 } }
  }, `activity:${chatId}:${round}`)

  async function refresh() {
    if (note === 'busy') return
    setNote('busy')
    try {
      const r = await refreshRoom(chatId)
      setNote(r.refreshed ? 'idle' : 'soon')
      if (r.refreshed) setRound((n) => n + 1)
    } catch {
      setNote('failed')
    }
  }

  const groups: { day: string; items: ActivityItem[] }[] = []
  for (const i of l.items) {
    const day = dayLabel(new Date(i.happened_at))
    if (groups.at(-1)?.day === day) groups.at(-1)!.items.push(i)
    else groups.push({ day, items: [i] })
  }
  return (
    <>
      <div className="room-refresh">
        <span className="muted room-note">
          {state.checked ? t('activityChecked', { age: agoSince(state.checked) }) : ''}
          {note === 'soon' && ` ${t('activityTooSoon')}`}
          {note === 'failed' && ` ${t('roomLoadFailed')}`}
        </span>
        <Button variant="secondary" size="md" aria-disabled={note === 'busy' || undefined} aria-busy={note === 'busy' || undefined} onClick={() => void refresh()}>
          {t('activityRefresh')}
        </Button>
      </div>
      {state.unavailable && <p className="muted room-note">{t('activityUnavailable')}</p>}
      <TabState loading={l.loading} error={l.error} hasData={l.items.length > 0 || (!l.loading && l.error === null)} fresh={l.fresh} busy={l.busy} onRetry={l.retry}>
        {groups.map((g) => (
          <section key={g.day} aria-label={g.day}>
            <h3 className="room-heading">{g.day}</h3>
            <ul className="room-list">
              {g.items.map((i) => {
                const url = gh(i.url)
                const body = (
                  <>
                    <span className="room-row-main">
                      <span className="room-row-title">
                        {sentence(i)}: <bdi>{i.title}</bdi>
                      </span>
                      <span className="room-row-sub">{i.actor && <bdi>{i.actor}</bdi>}</span>
                    </span>
                    <time className="room-row-end" dateTime={i.happened_at}>{clock(new Date(i.happened_at))}</time>
                  </>
                )
                return (
                  <li key={i.id}>
                    {url ? (
                      <a className="row room-row" href={url} target="_blank" rel="noopener noreferrer">
                        {body}
                      </a>
                    ) : (
                      <div className="row room-row">{body}</div>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
        {l.items.length === 0 && !l.hasMore && <p className="muted room-note">{t('activityEmpty')}</p>}
        {l.hasMore && (
          <div className="room-more">
            {l.more === 'failed' && <p className="muted room-note">{t('loadMoreFailed')}</p>}
            <Button variant="secondary" size="md" aria-disabled={l.more === 'busy' || undefined} onClick={l.loadMore}>
              {t('loadMore')}
            </Button>
          </div>
        )}
      </TabState>
    </>
  )
}
