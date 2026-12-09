import { expect, test } from 'vitest'
import { highlight, mentionAt, suggest, wordsOf } from './searchText'

const shown = (text: string, q: string) => highlight(text, q).map((p) => (p.hit ? `[${p.text}]` : p.text)).join('')

test('the words of a query: special characters separate them', () => expect(wordsOf('bug@fix  (router)')).toEqual(['bug', 'fix', 'router']))
test('hits are marked at the start of a word, in any case, so a prefix is found', () => {
  expect(shown('Did you test the Router branch?', 'rou')).toBe('Did you test the [Rou]ter branch?')
  expect(shown('the trailing slash', 'slash trail')).toBe('the [trail]ing [slash]')
  expect(shown('a flash', 'lash')).toBe('a flash') // inside a word is no match
})
test('a query with regex characters cannot break it', () => expect(shown('cost is (5)', '(5')).toBe('cost is ([5])'))
test('a long text is cut around the first match', () => {
  const text = `${'word '.repeat(60)}needle ${'tail '.repeat(60)}`
  const s = shown(text, 'needle')
  expect(s).toContain('[needle]')
  expect(s.startsWith('…')).toBe(true)
  expect(s.endsWith('…')).toBe(true)
  expect(s.length).toBeLessThan(170)
})
test('no usable word: the start of the text, nothing marked', () => expect(shown('hello', '!!')).toBe('hello'))
test('@name before the caret: where it starts and what was typed', () => {
  expect(mentionAt('Thanks @bo', 10)).toEqual({ start: 7, query: 'bo' })
  expect(mentionAt('@', 1)).toEqual({ start: 0, query: '' })
  expect(mentionAt('mail a@b', 8)).toBeNull() // inside a word
  expect(mentionAt('Thanks @bo more', 15)).toBeNull() // the caret is past the name
})
test('suggestions match username or name from the start, five at most', () => {
  const people = Array.from({ length: 8 }, (_, i) => ({ username: `bo${i}`, display_name: `Person ${i}` }))
  expect(suggest(people, 'bo')).toHaveLength(5)
  expect(suggest(people, 'person 3')).toEqual([people[3]])
  expect(suggest(people, 'x')).toEqual([])
})
