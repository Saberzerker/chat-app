import { APP_NAME } from '../app-name'
import { t } from '../lang/i18n'

/** Shown while the sign-in check and then the chats load, as one still screen: an animation would replay between the two. It adds no delay. */
export function Splash() {
  return (
    <div className="center" role="status">
      <div className="splash-name">{APP_NAME}</div>
      <span className="visually-hidden">{t('loading')}</span>
    </div>
  )
}
