import { useState } from 'react'
import { t, type LabelKey } from '../lang/i18n'
import { savedTheme, setTheme, THEMES, type Theme } from '../theme/theme'

const NAME: Record<Theme, LabelKey> = { graphite: 'themeGraphite', midnight: 'themeMidnight', ember: 'themeEmber' }

/** Screen 316: three swatches. Choosing one changes the colors at once, so it is its own preview. */
export function ThemePicker() {
  const [theme, set] = useState(savedTheme)
  return (
    <div role="group" aria-label={t('appearanceSection')} className="themes">
      {THEMES.map((id) => (
        <button
          key={id}
          type="button"
          aria-pressed={theme === id}
          className={`theme-swatch theme-swatch--${id}`}
          onClick={() => {
            setTheme(id)
            set(id)
          }}
        >
          <span className="theme-dots">
            <span className="theme-dot theme-dot--accent" />
            <span className="theme-dot theme-dot--second" />
          </span>
          <span className="theme-name">{t(NAME[id])}</span>
        </button>
      ))}
    </div>
  )
}
