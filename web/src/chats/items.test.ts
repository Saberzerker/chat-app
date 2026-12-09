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
    expect(items.map((i) => ('day' in i ? 'day' : 'system' in i ? 'system' : 'notice' in i ? 'notice' : `${i.content}${i.time ? '+time' : ''}`))).toEqual(['day', 'message 1+time', 'day', 'message 2+time', 'message 3', 'message 4+time'])
  })
  test('messages that are not text are left out, pending ones come last with no time and say so', () => {
    const items = buildItems([msg(1), msg(2, { kind: 'system' })], [{ clientId: 'x', content: 'hello', at: Date.now(), failed: false }], 'me')
    const rows = items.filter((i) => !('day' in i))
    expect(rows).toHaveLength(2)
    expect(rows[1]).toMatchObject({ content: 'hello', mine: true, time: null, state: 'sending' })
  })
  test('a file going up is my own unsent row after the pending text, and gives way to its saved message (same client_id)', () => {
    const up = { id: 'u1', name: 'a.pdf', size: 100, loaded: 10, at: Date.now() }
    const pending = [{ clientId: 'x', content: 'hello', at: Date.now(), failed: false }]
    const rows = (messages: ReturnType<typeof msg>[]) => buildItems(messages, pending, 'me', false, undefined, undefined, [up]).filter((i) => !('day' in i))
    expect(rows([msg(1)])).toHaveLength(3)
    expect(rows([msg(1)]).at(-1)).toMatchObject({ key: 'uu1', mine: true, state: 'sending', time: null, upload: up })
    const saved = rows([msg(1), msg(2, { kind: 'media', sender_id: 'me', client_id: 'u1' })])
    expect(saved.map((i) => i.key)).toEqual(['m1', 'm2', 'px'])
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
    expect(items.map((i) => ('day' in i ? 'day' : 'system' in i ? i.system : 'notice' in i ? 'notice' : `${i.sender ?? '-'}`))).toEqual(['day', 'ANA', '-', '-', 'BOB', 'Bob left.', 'BOB'])
  })

  test('a media message is a row with its files and its caption', () => {
    const a = { id: 'a1', kind: 'document' as const, file_name: 'r.pdf', mime_type: 'application/pdf', size_bytes: 5, width: null, height: null, duration_ms: null, has_thumbnail: false }
    const row = buildItems([msg(1, { kind: 'media', content: '', attachments: [a] })], [], 'me').find((i) => 'files' in i)
    expect(row).toMatchObject({ content: '', files: [a] })
  })

  test('a reply carries its quote; a reply to a reply is a notice for others (one per thread in a row) and hidden for yourself', () => {
    const quote = { id: 'id-1', sender_id: 'bob', kind: 'text', content: 'first', deleted: false, attachment: null }
    const items = buildItems(
      [
        msg(1),
        msg(2, { sender_id: 'me', reply_to_id: 'id-1', thread_root_id: 'id-1', reply_to: quote }),
        msg(3, { reply_to_id: 'id-2', thread_root_id: 'id-1' }),
        msg(4, { reply_to_id: 'id-3', thread_root_id: 'id-1' }),
        msg(5, { sender_id: 'me', reply_to_id: 'id-4', thread_root_id: 'id-1' }),
        msg(6, { forwarded_from: { display_name: 'Ana', conversation_name: null } }),
      ],
      [],
      'me',
      false,
      () => null,
      (id) => id.toUpperCase(),
    )
    expect(items.map((i) => ('day' in i ? 'day' : 'system' in i ? 'system' : 'notice' in i ? `notice:${i.notice}:${i.root}` : `${i.content}`))).toEqual(['day', 'message 1', 'message 2', 'notice:BOB:id-1', 'message 6'])
    expect(items[2]).toMatchObject({ saved: { id: 'id-2', quote, root: 'id-1' } })
    expect(items[4]).toMatchObject({ saved: { forwarded: { display_name: 'Ana' } } })
  })
})
