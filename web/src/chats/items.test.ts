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
    expect(items.map((i) => ('day' in i ? 'day' : 'system' in i ? 'system' : `${i.content}${i.time ? '+time' : ''}`))).toEqual(['day', 'message 1+time', 'day', 'message 2+time', 'message 3', 'message 4+time'])
  })
  test('messages that are not text are left out, pending ones come last with no time and say so', () => {
    const items = buildItems([msg(1), msg(2, { kind: 'system' })], [{ clientId: 'x', content: 'hello', at: Date.now(), failed: false }], 'me')
    const rows = items.filter((i) => !('day' in i))
    expect(rows).toHaveLength(2)
    expect(rows[1]).toMatchObject({ content: 'hello', mine: true, time: null, state: 'sending' })
  })
  test('in a group the first message of someone else’s run carries their name, and system lines break runs', () => {
    const items = buildItems(
      [msg(1, { sender_id: 'ana' }), msg(2, { sender_id: 'ana' }), msg(3, { sender_id: 'me' }), msg(4, { sender_id: 'bob' }), msg(5, { kind: 'system' }), msg(6, { sender_id: 'bob' })],
      [],
      'me',
      true,
      () => 'Bob left.',
      (id) => id.toUpperCase(),
    )
    expect(items.map((i) => ('day' in i ? 'day' : 'system' in i ? i.system : `${i.sender ?? '-'}`))).toEqual(['day', 'ANA', '-', '-', 'BOB', 'Bob left.', 'BOB'])
  })

  test('a media message is a row with its files and its caption', () => {
    const a = { id: 'a1', kind: 'document' as const, file_name: 'r.pdf', mime_type: 'application/pdf', size_bytes: 5, width: null, height: null, duration_ms: null, has_thumbnail: false }
    const row = buildItems([msg(1, { kind: 'media', content: '', attachments: [a] })], [], 'me').find((i) => 'files' in i)
    expect(row).toMatchObject({ content: '', files: [a] })
  })
})
