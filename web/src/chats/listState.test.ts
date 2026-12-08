import { describe, expect, test } from 'vitest'
import { applyMessage, mergeList } from './listState'
import { item, msg } from './testData'

const at = (id: string, h: number) => item(id, { last_message: msg(1, { conversation_id: id, created_at: new Date(2026, 11, 8, h).toISOString() }) })

describe('applyMessage', () => {
  const list = [at('a', 9), at('b', 8), at('c', 7)]
  test('moves its chat to the top with one more unread', () => {
    const out = applyMessage(list, msg(2, { conversation_id: 'c' }), 'me', null)!
    expect(out.map((c) => c.id)).toEqual(['c', 'a', 'b'])
    expect(out[0].unread_count).toBe(1)
    expect(out[0].last_message?.seq).toBe(2)
  })
  test('my own message, and a message in the chat that is open, add no unread', () => {
    expect(applyMessage(list, msg(2, { conversation_id: 'b', sender_id: 'me' }), 'me', null)![0].unread_count).toBe(0)
    expect(applyMessage(list, msg(2, { conversation_id: 'b' }), 'me', 'b')![0].unread_count).toBe(0)
  })
  test('a repeat or an older message changes nothing', () => {
    expect(applyMessage(list, msg(1, { conversation_id: 'a' }), 'me', null)).toBe(list)
  })
  test('a chat the list does not have returns null: fetch the list', () => {
    expect(applyMessage(list, msg(1, { conversation_id: 'new' }), 'me', null)).toBeNull()
  })
})

describe('mergeList', () => {
  test('a chat opened here shows no unread after the list is fetched again, until something newer comes', () => {
    const server = [item('a', { last_message: msg(5, { conversation_id: 'a' }), unread_count: 3 })]
    expect(mergeList(server, server, new Map([['a', 5]]))[0].unread_count).toBe(0)
    expect(mergeList(server, server, new Map([['a', 4]]))[0].unread_count).toBe(3)
  })
  test('an answer asked for before a live message does not undo it', () => {
    const have = [item('a', { last_message: msg(6, { conversation_id: 'a' }), unread_count: 1 })]
    const server = [item('a', { last_message: msg(5, { conversation_id: 'a' }), unread_count: 0 })]
    expect(mergeList(server, have, new Map())[0].last_message?.seq).toBe(6)
  })
  test('newest first, by the time of the newest message', () => {
    const out = mergeList([at('a', 7), at('b', 9), item('c', { created_at: new Date(2026, 11, 8, 8).toISOString() })], [], new Map())
    expect(out.map((c) => c.id)).toEqual(['b', 'c', 'a'])
  })
})
