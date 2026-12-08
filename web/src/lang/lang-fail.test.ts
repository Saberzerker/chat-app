import { expect, test, vi } from 'vitest'

// The Arabic file cannot be loaded (a tab left open across a deploy: the file is gone).
vi.mock('./ar', () => {
  throw new Error('404')
})

test('a language file that fails to load keeps the current language, and the page stays usable', async () => {
  const { setLanguage, t } = await import('./i18n')
  expect(await setLanguage('ar')).toBe(false)
  expect(document.documentElement.dir).not.toBe('rtl')
  expect(t('continue')).toBe('Continue')
  expect(await setLanguage('en')).toBe(true)
})
