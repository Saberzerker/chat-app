/** 4100 -> "4.1K" in the page's language, digits 0-9 always. */
export function compact(n: number): string {
  const lang = document.documentElement.lang || 'en'
  try {
    return new Intl.NumberFormat(`${lang}-u-nu-latn`, { notation: 'compact', maximumFractionDigits: 1 }).format(n)
  } catch {
    return String(n)
  }
}

/** "10 min. ago" for an age in seconds (the page's language, digits 0-9). */
export function ago(seconds: number): string {
  const lang = `${document.documentElement.lang || 'en'}-u-nu-latn`
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto', style: 'short' })
  const s = Math.max(0, seconds)
  if (s < 60) return rtf.format(0, 'second')
  if (s < 3600) return rtf.format(-Math.floor(s / 60), 'minute')
  if (s < 86400) return rtf.format(-Math.floor(s / 3600), 'hour')
  return rtf.format(-Math.floor(s / 86400), 'day')
}
export const agoSince = (iso: string) => ago((Date.now() - Date.parse(iso)) / 1000)
