import { describe, expect, test } from 'vitest'
import { buildItems } from './items'
import { msg } from './testData'

const day = (d: number, h: number, m: number) => new Date(2026, 11, d, h, m).toISOString()

describe('buildItems', () => {
  test('a date separator where the day changes, and one time under each run inside a minute', () => {
    const items = buildItems(
      [msg(1, { created_at: day(7, 9, 0) }), msg(2, { created_at: day(8, 10, 0) }), msg(3, { created_at: day(8, 10, 0), sender_id: 'me' }), msg(4, { created_at: day(8, 10, 0), sender_id: 'me' })],
      [],
      'me',
    )
    expect(items.map((i) => ('day' in i ? 'day' : `${i.content}${i.time ? '+time' : ''}`))).toEqual(['day', 'message 1+time', 'day', 'message 2+time', 'message 3', 'message 4+time'])
  })
  test('messages that are not text are left out, pending ones come last with no time and say so', () => {
    const items = buildItems([msg(1), msg(2, { kind: 'system' })], [{ clientId: 'x', content: 'hello', at: Date.now(), failed: false }], 'me')
    const rows = items.filter((i) => !('day' in i))
    expect(rows).toHaveLength(2)
    expect(rows[1]).toMatchObject({ content: 'hello', mine: true, time: null, state: 'sending' })
  })
})
