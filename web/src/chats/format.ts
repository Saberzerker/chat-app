import { t } from '../lang/i18n'

// Times and dates in the app's language and this device's time zone. Digits stay 0-9 (the designs show them so in Arabic too).
const locale = () => `${document.documentElement.lang || 'en'}-u-nu-latn`
const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
/** 0 = today, 1 = yesterday ... in this time zone. */
const daysAgo = (d: Date, now: Date) => Math.round((day(now) - day(d)) / 864e5)
const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale(), o).format(d)

export const clock = (d: Date) => fmt(d, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const date = (d: Date, now: Date) => fmt(d, { day: 'numeric', month: 'short', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) })

/** The time on a chat row: the clock today, then Yesterday, the weekday for the last week, then the date. */
export function rowTime(d: Date, now = new Date()): string {
  const n = daysAgo(d, now)
  return n <= 0 ? clock(d) : n === 1 ? t('yesterday') : n < 7 ? fmt(d, { weekday: 'short' }) : date(d, now)
}

/** The label of a date separator inside a chat. */
export function dayLabel(d: Date, now = new Date()): string {
  const n = daysAgo(d, now)
  return n <= 0 ? t('today') : n === 1 ? t('yesterday') : date(d, now)
}

/** Two times fall on the same calendar day (this time zone). */
export const sameDay = (a: Date, b: Date) => day(a) === day(b)
/** Two times fall in the same minute: a run of messages shows one time. */
export const sameMinute = (a: Date, b: Date) => Math.floor(a.getTime() / 6e4) === Math.floor(b.getTime() / 6e4)
