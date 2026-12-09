import { useEffect, useId, useState } from 'react'
import { ApiError, getGithubProfile, type GithubProfile } from '../api/api'
import { t, useLanguage } from '../lang/i18n'
import { Spinner } from '../shared/icons'
import { heatLevel } from './heat'

type State = { kind: 'loading' } | { kind: 'hidden' } | { kind: 'unavailable' } | { kind: 'ok'; profile: GithubProfile }

const locale = () => `${document.documentElement.lang || 'en'}-u-nu-latn`
/** A date in the language. Day strings (YYYY-MM-DD) are read in UTC so they do not shift a day. */
const dateOf = (s: string, day = false) => new Intl.DateTimeFormat(locale(), { dateStyle: 'medium', timeZone: day ? 'UTC' : undefined }).format(new Date(day ? `${s}T00:00:00Z` : s))
const ago = (seconds: number) => {
  const rtf = new Intl.RelativeTimeFormat(locale(), { numeric: 'always' })
  if (seconds < 3600) return rtf.format(-Math.max(1, Math.floor(seconds / 60)), 'minute')
  if (seconds < 86400) return rtf.format(-Math.floor(seconds / 3600), 'hour')
  return rtf.format(-Math.floor(seconds / 86400), 'day')
}

/** The GitHub part of a profile card (the caller keys it by id, so each person starts loading). Hidden when GitHub has no such login (404); a busy GitHub without saved data shows a short line. */
export function GithubSection({ id }: { id: string }) {
  useLanguage() // re-render on a language change: dates and numbers follow it
  const headId = useId()
  const [state, setState] = useState<State>({ kind: 'loading' })

  useEffect(() => {
    const ctl = new AbortController()
    getGithubProfile(id, ctl.signal).then(
      (profile) => setState({ kind: 'ok', profile }),
      (e: unknown) => {
        if (ctl.signal.aborted) return
        setState(e instanceof ApiError && e.status === 404 ? { kind: 'hidden' } : { kind: 'unavailable' })
      },
    )
    return () => ctl.abort()
  }, [id])

  if (state.kind === 'hidden') return null
  const heading = (
    <h3 id={headId} className="gh-title">
      {t('ghHeading')}
    </h3>
  )
  if (state.kind === 'loading') return <section className="gh" aria-labelledby={headId}>{heading}<Spinner /></section>
  if (state.kind === 'unavailable')
    return (
      <section className="gh" aria-labelledby={headId}>
        {heading}
        <p className="gh-sub">{t('githubBusy')}</p>
      </section>
    )

  const { data: g, stale, age_seconds } = state.profile
  const max = Math.max(0, ...g.days.map((d) => d.count))
  const busiest = g.days.reduce((a, d) => (d.count > a.count ? d : a), { date: '', count: 0 })
  const pad = g.days.length ? new Date(`${g.days[0].date}T00:00:00Z`).getUTCDay() : 0 // weeks start on Sunday, one column each
  return (
    <section className="gh" aria-labelledby={headId}>
      {heading}
      <a className="btn btn-secondary btn--md gh-follow" href={g.html_url} target="_blank" rel="noopener noreferrer">
        {t('ghFollow')}
        <span className="visually-hidden"> {t('ghNewTab')}</span>
      </a>
      {stale && <p className="gh-sub">{t('ghUpdated', { age: ago(age_seconds) })}</p>}
      {g.days.length > 0 && (
        <>
          <p className="gh-sub">{t('ghContributions', { n: g.contributions_total })}</p>
          <div
            className="hm"
            role="img"
            aria-label={max > 0 ? t('ghHeatmapLabel', { date: dateOf(busiest.date, true), n: busiest.count }) : t('ghHeatmapEmpty')}
          >
            {Array.from({ length: pad }, (_, i) => <i key={`pad${i}`} className="hm-pad" />)}
            {g.days.map((d) => (
              <i key={d.date} className={`hm-${heatLevel(d.count, max)}`} title={`${d.date}: ${d.count}`} />
            ))}
          </div>
        </>
      )}
      <ul className="gh-stats">
        <li>{t('ghFollowers', { n: g.followers })}</li>
        <li>{t('ghRepos', { n: g.public_repos })}</li>
        <li>{t('ghSince', { date: dateOf(g.created_at) })}</li>
      </ul>
      {g.languages.length > 0 && (
        <div className="gh-langs">
          <p className="gh-sub">{t('ghLanguages')}</p>
          <ul className="gh-stats">
            {g.languages.slice(0, 3).map((l) => (
              <li key={l.name}>
                <bdi>{l.name}</bdi> {t('ghPercent', { percent: l.percent })}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
