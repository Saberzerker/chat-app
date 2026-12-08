import { APP_NAME } from '../app-name'
import { t } from '../lang/i18n'

/** Shown only while the first sign-in check runs; it never waits for anything, so it adds no delay. */
export function Splash() {
  return (
    <div className="center" role="status">
      <div className="splash-name">{APP_NAME}</div>
      <span className="visually-hidden">{t('loading')}</span>
    </div>
  )
}
