import { t } from '../lang/i18n'
import { Spinner } from '../shared/icons'
import { targetLabel, toggleOriginal, type Translation } from './translate'
import './translate.css'

/** Under a received message's text (screens 608 and 609): the spinner while translating, then the Show original / Show translation toggle. */
export function TranslateNote({ id, tr }: { id: string; tr: Translation }) {
  if (tr.status === 'busy')
    return (
      <div className="msg-translate" role="status">
        <Spinner size={12} />
        {t('translatingTo', { lang: t(targetLabel(tr.target)) })}
      </div>
    )
  if (tr.status === 'failed') return <div className="msg-translate">{t('translateFailed')}</div>
  return (
    <div className="msg-translate">
      {tr.original ? t('original') : t('translated')} ·{' '}
      <button type="button" className="msg-translate-toggle" onClick={() => toggleOriginal(id)}>
        {tr.original ? t('showTranslation') : t('showOriginal')}
      </button>
    </div>
  )
}
