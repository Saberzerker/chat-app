/** 4100 -> "4.1K" in the page's language, digits 0-9 always. */
export function compact(n: number): string {
  const lang = document.documentElement.lang || 'en'
  try {
    return new Intl.NumberFormat(`${lang}-u-nu-latn`, { notation: 'compact', maximumFractionDigits: 1 }).format(n)
  } catch {
    return String(n)
  }
}
