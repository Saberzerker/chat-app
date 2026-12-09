import { t } from '../lang/i18n'
import { AlertIcon, CloseIcon } from '../shared/icons'
import { formatSize, MAX_BYTES, percent } from './files'
import type { Notice, Upload } from './uploadsState'

const WHY = {
  tooLarge: ['refuseTooLarge', 'refuseTooLargeHelp'],
  type: ['refuseType', 'refuseTypeHelp'],
  empty: ['refuseEmpty', 'refuseEmptyHelp'],
  busy: ['refuseBusy', 'refuseBusyHelp'],
  failed: ['refuseFailed', 'refuseFailedHelp'],
} as const

/** Above the composer: a card per file going up (screen 407) and the notice for a refused one (screen 408). */
export function UploadTray({ items, notice, onCancel, onDismiss, onChoose }: { items: Upload[]; notice: Notice | null; onCancel: (id: string) => void; onDismiss: () => void; onChoose: () => void }) {
  if (items.length === 0 && !notice) return null
  return (
    <div className="upload-tray">
      {items.map((u) => (
        <div key={u.id} className="upload-card">
          <div className="upload-info">
            <bdi className="upload-name">{u.name}</bdi>
            <span className="upload-meta" role="progressbar" aria-label={t('uploading', { name: u.name })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent(u.loaded, u.size)}>
              {t('uploadProgress', { pct: String(percent(u.loaded, u.size)), size: formatSize(u.size) })}
            </span>
          </div>
          <button type="button" className="avatar avatar-30 icon-btn" aria-label={t('uploadCancel', { name: u.name })} onClick={() => onCancel(u.id)}>
            <CloseIcon size={14} />
          </button>
        </div>
      ))}
      {notice && (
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
      )}
    </div>
  )
}
