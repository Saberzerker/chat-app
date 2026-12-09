import { expect, test } from 'vitest'
import { parseInline, parseMessage } from './parse'
import { applyWrap } from './wrap'

test('each format becomes its own node', () => {
  expect(parseInline('**b** *i* ~~s~~ `c`')).toEqual([
    { t: 'bold', kids: [{ t: 'text', text: 'b' }] }, { t: 'text', text: ' ' },
    { t: 'italic', kids: [{ t: 'text', text: 'i' }] }, { t: 'text', text: ' ' },
    { t: 'strike', kids: [{ t: 'text', text: 's' }] }, { t: 'text', text: ' ' },
    { t: 'code', text: 'c' },
  ])
})

test('formats nest, and code keeps its marks as text', () => {
  expect(parseInline('**a *b* c**')).toEqual([{ t: 'bold', kids: [{ t: 'text', text: 'a ' }, { t: 'italic', kids: [{ t: 'text', text: 'b' }] }, { t: 'text', text: ' c' }] }])
  expect(parseInline('`**x**`')).toEqual([{ t: 'code', text: '**x**' }])
})

test('plain text, lone stars and snake_case stay as they are', () => {
  for (const s of ['hello', '2 * 3 * 4', 'a_b_c', '** nope **']) expect(parseInline(s)).toEqual([{ t: 'text', text: s }])
})

test('links: markdown and bare, trailing punctuation left out', () => {
  expect(parseInline('see [docs](https://a.dev/x) and https://b.dev/y.')).toEqual([
    { t: 'text', text: 'see ' }, { t: 'link', href: 'https://a.dev/x', text: 'docs' },
    { t: 'text', text: ' and ' }, { t: 'link', href: 'https://b.dev/y', text: 'https://b.dev/y' }, { t: 'text', text: '.' },
  ])
})

test('javascript: and data: links, and script tags, stay as text', () => {
  expect(parseInline('[x](javascript:alert(1))')).toEqual([{ t: 'text', text: '[x](javascript:alert(1))' }])
  expect(parseInline('[x](data:text/html,hi)')).toEqual([{ t: 'text', text: '[x](data:text/html,hi)' }])
  expect(parseInline('<script>alert(1)</script>')).toEqual([{ t: 'text', text: '<script>alert(1)</script>' }])
})

test('code blocks: language, body, and an unclosed fence stays text', () => {
  expect(parseMessage('look\n```ts\nlet a = 1\n```\nok')).toEqual([
    { t: 'text', kids: [{ t: 'text', text: 'look' }] },
    { t: 'code', lang: 'ts', code: 'let a = 1' },
    { t: 'text', kids: [{ t: 'text', text: 'ok' }] },
  ])
  expect(parseMessage('```\n**x**\n```')).toEqual([{ t: 'code', lang: '', code: '**x**' }])
  expect(parseMessage('```ts\nopen')[0].t).toBe('text')
})

test('the toolbar wraps the selection and keeps it selected', () => {
  expect(applyWrap('say hi now', 4, 6, 'bold')).toEqual({ value: 'say **hi** now', start: 6, end: 8 })
  expect(applyWrap('x', 0, 0, 'code')).toEqual({ value: '``x', start: 1, end: 1 })
  expect(applyWrap('a b', 2, 3, 'block')).toEqual({ value: 'a \n```\nb\n```', start: 7, end: 8 })
  const l = applyWrap('go', 0, 2, 'link')
  expect(l.value.slice(l.start, l.end)).toBe('https://')
})
