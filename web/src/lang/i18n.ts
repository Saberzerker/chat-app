import { Fragment, createElement, useSyncExternalStore, type ReactNode } from 'react'
import { en, type Label } from './en'

// Tiny i18n, no library: English is always loaded (the fallback); any other language is its own file, loaded only when chosen.
export type LabelKey = keyof typeof en
type Strings = Partial<Record<LabelKey, Label>>

export const LANGUAGES = [
  { code: 'en', name: 'English', dir: 'ltr' },
  { code: 'ar', name: 'العربية', dir: 'rtl' },
] as const
export type LanguageCode = (typeof LANGUAGES)[number]['code']

const loaders: Record<LanguageCode, () => Promise<Strings>> = {
  en: async () => en,
  ar: () => import('./ar').then((m) => m.ar),
}
const STORAGE_KEY = 'chat.language'

let current: { code: LanguageCode; strings: Strings } = { code: 'en', strings: en }
const listeners = new Set<() => void>()

const isCode = (c: unknown): c is LanguageCode => LANGUAGES.some((l) => l.code === c)

/** The language the person chose before, or null if they never did (storage may be blocked or hold junk). */
export function chosenLanguage(): LanguageCode | null {
  try {
    const c = localStorage.getItem(STORAGE_KEY)
    return isCode(c) ? c : null
  } catch {
    return null
  }
}

export function saveLanguage(code: LanguageCode) {
  try {
    localStorage.setItem(STORAGE_KEY, code)
  } catch {
    // Private mode: the choice just lasts until the tab closes.
  }
}

/** First of the device's languages that we have, else English. */
export function deviceLanguage(): LanguageCode {
  for (const tag of navigator.languages ?? [navigator.language]) {
    const c = tag.toLowerCase().split('-')[0]
    if (isCode(c)) return c
  }
  return 'en'
}

/** Loads the language, then switches text and <html lang> together. The layout never mirrors: <html dir> stays ltr and only
 *  text runs right to left, through dir="auto" on text (P-16). If the file cannot load (a tab left open
 *  across a deploy, or no network) nothing changes: the current language stays and the page stays usable. Returns whether it switched. */
export async function setLanguage(code: LanguageCode): Promise<boolean> {
  let strings: Strings
  try {
    strings = await loaders[code]()
  } catch {
    return false
  }
  current = { code, strings }
  document.documentElement.lang = code
  listeners.forEach((l) => l())
  return true
}

function pick(label: Label, n: unknown): string {
  if (typeof label === 'string') return label
  const form = typeof n === 'number' ? new Intl.PluralRules(current.code).select(n) : 'other'
  return label[form] ?? label.other
}

type Values = Record<string, ReactNode>

/** Label text with {placeholders} filled. Numbers are written in the language's own digits. */
export function t(key: LabelKey, values: Record<string, string | number> = {}): string {
  const label = current.strings[key] ?? en[key]
  const nf = new Intl.NumberFormat(current.code)
  return pick(label, values.n).replace(/\{(\w+)\}/g, (m, k: string) => {
    const v = values[k]
    return v === undefined ? m : typeof v === 'number' ? nf.format(v) : v
  })
}

/** The number on an unread badge: 99+ past 99, in the language's own digits. */
export const badge = (n: number) => (n > 99 ? t('badgeMax', { n: 99 }) : t('badgeCount', { n }))

/** Like t(), but placeholders may be React elements (for example a <bdi> around a username). */
export function rich(key: LabelKey, values: Values): ReactNode {
  const text = t(key, {})
  return text.split(/(\{\w+\})/).map((part, i) => {
    const name = /^\{(\w+)\}$/.exec(part)?.[1]
    return createElement(Fragment, { key: i }, name && name in values ? values[name] : part)
  })
}

/** Re-renders the component when the language changes; returns the current code. */
export function useLanguage(): LanguageCode {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => current.code,
  )
}

export { en }
