import { useEffect, useState } from 'react'
import { listArchived, type ListItem } from '../api/api'
import { useApp } from '../app/context'
import { ChatRows } from '../chats/ChatRows'
import { t } from '../lang/i18n'
import { BackIcon } from '../shared/icons'
import { Link } from '../shared/Link'
import { LoadAlert } from '../shared/LoadAlert'

/** Screen 403: the chats this person archived. They stay here when a message arrives; ⋯ unarchives. */
export function ArchivedPane({ wide, onChanged }: { wide: boolean; onChanged: () => void }) {
  const { reloadChats } = useApp()
  const [items, setItems] = useState<ListItem[] | 'loading' | 'error'>('loading')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const ctl = new AbortController()
    listArchived(ctl.signal).then(
      (l) => !ctl.signal.aborted && setItems(l),
      () => !ctl.signal.aborted && setItems('error'),
    )
    return () => ctl.abort()
  }, [attempt])
  return (
    <section aria-label={t('archivedTitle')} className="chats-pane">
      <div className="chats-head">
        <Link to="/" className="icon-link arch-back" aria-label={t('backToChats')}>
          <BackIcon size={22} />
        </Link>
        <h1 className="chats-title" tabIndex={-1} data-focus-home>
          {t('archivedTitle')}
        </h1>
      </div>
      <p className="arch-note">{t('archivedNote')}</p>
      {items === 'loading' ? (
        <p className="nc-loading" role="status">
          {t('loading')}
        </p>
      ) : items === 'error' ? (
        <LoadAlert text={t('archivedLoadFailed')} onRetry={() => (setItems('loading'), setAttempt((n) => n + 1))} />
      ) : items.length === 0 ? (
        <p className="arch-note">{t('archivedNone')}</p>
      ) : (
        <ChatRows wide={wide} items={items} archived onChanged={() => {
            setAttempt((n) => n + 1)
            reloadChats()
            onChanged()
          }} />
      )}
    </section>
  )
}
