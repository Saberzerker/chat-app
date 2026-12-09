export const THEMES = ['graphite', 'midnight', 'ember'] as const
export type Theme = (typeof THEMES)[number]
const KEY = 'chat.theme'

export const isTheme = (v: unknown): v is Theme => THEMES.includes(v as Theme)

/** The theme this device chose, or graphite (storage may be blocked or hold junk). */
export function savedTheme(): Theme {
  try {
    const v = localStorage.getItem(KEY)
    return isTheme(v) ? v : 'graphite'
  } catch {
    return 'graphite'
  }
}

/** Shows the theme now and remembers it on this device. */
export function setTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme
  try {
    localStorage.setItem(KEY, theme)
  } catch {
    // Private mode: the choice lasts until the tab closes.
  }
}

/** Called once before the first paint. */
export const applySavedTheme = () => void (document.documentElement.dataset.theme = savedTheme())
