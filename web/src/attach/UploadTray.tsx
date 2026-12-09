import { t } from '../lang/i18n'
import { AlertIcon, CloseIcon } from '../shared/icons'
import { formatSize, MAX_BYTES } from './files'
import type { Notice } from './uploadsState'

const WHY = {
  tooLarge: ['refuseTooLarge', 'refuseTooLargeHelp'],
  type: ['refuseType', 'refuseTypeHelp'],
  empty: ['refuseEmpty', 'refuseEmptyHelp'],
  busy: ['refuseBusy', 'refuseBusyHelp'],
  failed: ['refuseFailed', 'refuseFailedHelp'],
} as const

/** Above the composer: the notice for a refused or failed file (screen 408). Files going up are bubbles in the list (screen 407). */
export function UploadTray({ notice, onDismiss, onChoose }: { notice: Notice | null; onDismiss: () => void; onChoose: () => void }) {
  if (!notice) return null
  return (
    <div className="upload-tray">
      <div className="upload-notice" role="alert">
        <AlertIcon />
        <div className="upload-info">
          <bdi className="upload-name">{t(WHY[notice.why][0], { name: notice.name })}</bdi>
          <span className="upload-meta">{t(WHY[notice.why][1], { max: formatSize(MAX_BYTES), size: formatSize(notice.size) })}</span>
        </div>
        <button type="button" className="btn-secondary upload-choose" onClick={onChoose}>
          {t('chooseAnother')}
        </button>
        <button type="button" className="avatar avatar-30 icon-btn" aria-label={t('dismiss')} onClick={onDismiss}>
          <CloseIcon size={14} />
        </button>
      </div>
    </div>
  )
}
