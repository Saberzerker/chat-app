import { LANGUAGES, deviceLanguage, saveLanguage, setLanguage, t, useLanguage } from '../lang/i18n'
import { Button } from '../shared/Button'
import { useFocusOnMount } from '../shared/focus'
import { Shell } from './Shell'

/** Screen 01. Picking a language switches the page at once; Continue remembers it. */
export function LanguageStep({ onDone }: { onDone: () => void }) {
  const current = useLanguage()
  const device = deviceLanguage()
  const heading = useFocusOnMount<HTMLHeadingElement>()
  const names = new Intl.DisplayNames(current, { type: 'language' })

  return (
    <Shell step="language" roomy>
      <h1 ref={heading} tabIndex={-1} className="title">
        {t('languageTitle')}
      </h1>
      <fieldset className="lang-list">
        <legend className="visually-hidden">{t('languageGroup')}</legend>
        {LANGUAGES.map((l) => (
          <label key={l.code} className="lang-row">
            <input type="radio" name="language" value={l.code} checked={current === l.code} onChange={() => void setLanguage(l.code)} />
            <span className="lang-text">
              <span className="lang-name">
                <bdi lang={l.code} dir={l.dir}>
                  {l.name}
                </bdi>
              </span>
              <span className="lang-sub">{names.of(l.code)}</span>
            </span>
            <span className="lang-hint">{l.code === device ? t('languageDevice') : l.dir === 'rtl' ? t('languageRtl') : ''}</span>
          </label>
        ))}
      </fieldset>
      <Button
        variant="primary"
        className="lang-continue"
        onClick={() => {
          saveLanguage(current)
          onDone()
        }}
      >
        {t('continue')}
      </Button>
    </Shell>
  )
}
