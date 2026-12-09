import type { ReactNode } from 'react'
import { t } from '../lang/i18n'
import { Button } from '../shared/Button'
import { AlertIcon, Spinner } from '../shared/icons'
import { LoadAlert } from '../shared/LoadAlert'
import { ago } from './format'
import type { Freshness } from './useLoad'

/** The banner every tab shows while GitHub could not be asked (screens 514 and 515): saved data, how old, and Try again. */
export function BusyBanner({ age, onRetry, busy }: { age: number; onRetry: () => void; busy: boolean }) {
  return (
    <div role="status" className="banner room-busy">
      <AlertIcon />
      <span className="room-busy-text">
        <strong>{t('githubBusy')}</strong> {t('githubBusySaved', { age: ago(age) })}
      </span>
      {/* aria-disabled, not disabled: pressing it must not drop the keyboard's place */}
      <Button variant="secondary" size="md" aria-disabled={busy || undefined} onClick={() => !busy && onRetry()}>
        {t('retry')}
      </Button>
    </div>
  )
}

/** What a tab shows while loading, when it failed, and with the busy banner over saved data. */
export function TabState({ loading, error, hasData, fresh, busy, onRetry, children }: { loading: boolean; error: number | null; hasData: boolean; fresh: Freshness; busy: boolean; onRetry: () => void; children: ReactNode }) {
  if (loading) {
    return (
      <p className="nc-loading" role="status">
        <Spinner size={18} />
        {t('loading')}
      </p>
    )
  }
  if (!hasData && error !== null) return <LoadAlert text={error === 404 ? t('roomGone') : t('roomLoadFailed')} onRetry={error === 404 ? undefined : onRetry} />
  return (
    <>
      {fresh.stale && <BusyBanner age={fresh.age} onRetry={onRetry} busy={busy} />}
      {hasData && error !== null && !fresh.stale && <LoadAlert text={t('roomLoadFailed')} onRetry={onRetry} />}
      {children}
    </>
  )
}
