import { t } from '../lang/i18n'
import { Button } from './Button'
import { AlertIcon } from './icons'

/** The red "couldn't load" box. With `onRetry` it has the Try again button. */
export function LoadAlert({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="alert">
      <AlertIcon />
      <div className="alert-body">
        <div className="alert-text">{text}</div>
        {onRetry && (
          <Button variant="secondary" size="md" className="nc-btn" onClick={onRetry}>
            {t('retry')}
          </Button>
        )}
      </div>
    </div>
  )
}
