import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { setLanguage } from '../lang/i18n'
import { dayLabel, rowTime, sameDay, sameMinute } from './format'

const now = new Date(2026, 11, 8, 15, 30)
beforeEach(() => setLanguage('en'))
afterEach(() => setLanguage('en'))

describe('times', () => {
  test('a row shows the clock today, Yesterday, the weekday for a week, then the date', () => {
    expect(rowTime(new Date(2026, 11, 8, 9, 5), now)).toBe('09:05')
    expect(rowTime(new Date(2026, 11, 7, 23, 59), now)).toBe('Yesterday')
    expect(rowTime(new Date(2026, 11, 4, 12), now)).toBe('Fri')
    expect(rowTime(new Date(2026, 10, 15, 12), now)).toBe('Nov 15')
    expect(rowTime(new Date(2025, 10, 15, 12), now)).toBe('Nov 15, 2025')
  })
  test('the day is the device day: 00:10 is the new day even though it is the same instant elsewhere', () => {
    expect(dayLabel(new Date(2026, 11, 8, 0, 10), now)).toBe('Today')
    expect(dayLabel(new Date(2026, 11, 7, 23, 50), now)).toBe('Yesterday')
    expect(sameDay(new Date(2026, 11, 7, 23, 50), new Date(2026, 11, 8, 0, 10))).toBe(false)
  })
  test('the same minute', () => {
    expect(sameMinute(new Date(2026, 11, 8, 10, 4, 1), new Date(2026, 11, 8, 10, 4, 59))).toBe(true)
    expect(sameMinute(new Date(2026, 11, 8, 10, 4, 59), new Date(2026, 11, 8, 10, 5, 0))).toBe(false)
  })
  test('in Arabic the words and the date follow the language, the digits stay 0-9', async () => {
    await setLanguage('ar')
    expect(dayLabel(new Date(2026, 11, 8, 1), now)).toBe('اليوم')
    expect(rowTime(new Date(2026, 11, 8, 9, 5), now)).toBe('09:05')
    expect(rowTime(new Date(2026, 10, 15, 12), now)).toMatch(/15/)
  })
})
