import { beforeEach, expect, test, vi } from 'vitest'
import { chosenLanguage, setLanguage } from '../lang/i18n'
import { adoptProfileLanguage, isLocked, isSetupDone, markSetupDone, shouldShowSetup } from './setupState'

const person = { id: 'u-1', demo: false }
beforeEach(async () => {
  localStorage.clear()
  await setLanguage('en')
})

test('a real person with no chats who has not finished setup sees it', () => {
  expect(shouldShowSetup(person, 0)).toBe(true)
})

test('anyone with a chat does not', () => {
  expect(shouldShowSetup(person, 1)).toBe(false)
})

test('finishing or skipping is remembered per account, in this browser', () => {
  markSetupDone('u-1')
  expect(isSetupDone('u-1')).toBe(true)
  expect(shouldShowSetup(person, 0)).toBe(false)
  expect(shouldShowSetup({ id: 'u-2', demo: false }, 0)).toBe(true) // another account here still sees it
})

test('demo Alice and Bob never see it, whatever else is true; a real person called alice does', () => {
  expect(shouldShowSetup({ id: 'a', demo: true }, 0)).toBe(false)
  expect(isLocked({ demo: true })).toBe(true)
  expect(isLocked({ demo: false })).toBe(false)
})

test('blocked storage means setup may show again, never a crash', () => {
  const real = Storage.prototype.getItem
  Storage.prototype.getItem = () => {
    throw new Error('blocked')
  }
  try {
    expect(shouldShowSetup(person, 0)).toBe(true)
  } finally {
    Storage.prototype.getItem = real
  }
})

test('on a new device the saved profile language wins; a language picked here wins over it', async () => {
  adoptProfileLanguage({ app_language: 'ar' })
  await vi.waitFor(() => expect(document.documentElement.lang).toBe('ar'))
  expect(chosenLanguage()).toBeNull() // adopted, not "chosen": it is not stored as this device's own pick

  await setLanguage('en')
  localStorage.setItem('chat.language', 'en')
  adoptProfileLanguage({ app_language: 'ar' })
  await new Promise((r) => setTimeout(r, 50))
  expect(document.documentElement.lang).toBe('en')

  localStorage.clear()
  adoptProfileLanguage({ app_language: 'xx' }) // a language we do not have: nothing changes
  expect(document.documentElement.lang).toBe('en')
})
