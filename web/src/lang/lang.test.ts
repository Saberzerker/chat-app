import { expect, test } from 'vitest'
import { ar } from './ar'
import { en } from './en'
import { rich, setLanguage, t } from './i18n'

// A plural form like "one" may spell the number out, so compare the set across all forms.
const placeholders = (label: unknown) =>
  [...new Set([...JSON.stringify(label).matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort().join(',')

// Every source file of the app as text (tests excluded).
const files = import.meta.glob(['../**/*.ts', '../**/*.tsx', '!../**/*.test.*'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>

test('every label the code asks for exists in English', () => {
  const missing: string[] = []
  expect(Object.keys(files).length).toBeGreaterThan(10) // the glob really found the app
  for (const [file, text] of Object.entries(files)) {
    // t('key') and rich('key'): the only ways the code asks for a label
    for (const m of text.matchAll(/\b(?:t|rich)\(\s*'([\w.]+)'/g)) {
      if (!(m[1] in en)) missing.push(`${file}: ${m[1]}`)
    }
  }
  expect(missing).toEqual([])
})

test('Arabic only has labels English has, with the same placeholders', () => {
  for (const [key, label] of Object.entries(ar)) {
    expect(key in en, `${key} is not an English label`).toBe(true)
    expect(placeholders(label), key).toBe(placeholders(en[key as keyof typeof en]))
  }
})

test('plural labels in Arabic have every form Arabic needs', () => {
  const forms = new Intl.PluralRules('ar').resolvedOptions().pluralCategories
  for (const [key, label] of Object.entries(ar)) {
    if (typeof label === 'string') continue
    expect(Object.keys(label).sort(), key).toEqual([...forms].sort())
  }
})

test('English shows for a label a language leaves out, and plurals follow the language', async () => {
  await setLanguage('ar')
  expect(document.documentElement.lang).toBe('ar')
  expect(document.documentElement.dir).toBe('rtl')
  expect(t('continue')).toBe(ar.continue)
  expect(t('retryIn', { n: 1 })).toBe('نعيد المحاولة بعد ثانية واحدة')
  expect(t('retryIn', { n: 2 })).toBe('نعيد المحاولة بعد ثانيتين')
  expect(t('retryIn', { n: 5 })).toContain('ثوانٍ')

  delete (ar as Record<string, unknown>).cancel // pretend Arabic has no "cancel" yet
  expect(t('cancel')).toBe(en.cancel)

  await setLanguage('en')
  expect(document.documentElement.dir).toBe('ltr')
  expect(t('retryIn', { n: 1 })).toBe('Trying again in 1 second')
  expect(t('retryIn', { n: 12 })).toBe('Trying again in 12 seconds')
  expect(t('tryAs', { name: 'Alice' })).toBe('Try as Alice')
})

test('rich() puts elements where the placeholders are', () => {
  const nodes = rich('continueAs', { name: 'X' }) as unknown[]
  expect(nodes.length).toBeGreaterThan(1)
})
