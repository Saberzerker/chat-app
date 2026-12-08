import { useSyncExternalStore } from 'react'
import { getLive, onLive } from '../chats/realtime'
import { isRetrying, subscribeOutbox } from '../chats/outbox'
import { t } from '../lang/i18n'
import { Spinner } from '../shared/icons'

const onlineSub = (cb: () => void) => (addEventListener('online', cb), addEventListener('offline', cb), () => (removeEventListener('online', cb), removeEventListener('offline', cb)))

/** Screen 19. Shown while the live connection is down, the network is gone, or a message cannot reach the server yet. The app keeps working. */
export function ReconnectingBanner() {
  const online = useSyncExternalStore(onlineSub, () => navigator.onLine)
  const live = useSyncExternalStore(onLive, getLive)
  const retrying = useSyncExternalStore(subscribeOutbox, isRetrying)
  const show = !online || live === 'down' || retrying
  // The status region is always there, so screen readers hear the banner when it appears.
  return (
    <div role="status">
      {show && (
        <div className="banner conn-banner">
          <Spinner size={15} />
          <span className="conn-text">
            <b>{t('reconnecting')}</b> <span className="conn-hint">{t('reconnectingHint')}</span>
          </span>
        </div>
      )}
    </div>
  )
}
