import { describe, expect, test } from 'vitest'
import { chatReducer, initialChat } from './chatState'
import { applyChanges, cleanText, ellipsize, lengthOf, mergeBySeq, minutesLeft, settle } from './messages'
import { msg, range } from './testData'

describe('mergeBySeq', () => {
  test('puts messages in seq order whatever order they arrive in', () => {
    const out = mergeBySeq(range(1, 3), [msg(6), msg(5), msg(4)])
    expect(out.map((m) => m.seq)).toEqual([1, 2, 3, 4, 5, 6])
  })
  test('a message that arrives twice (live, then catch-up, then our own send) is kept once', () => {
    let list = range(1, 5)
    list = mergeBySeq(list, [msg(5)]) // live repeat
    list = mergeBySeq(list, range(4, 8)) // catch-up overlaps
    list = mergeBySeq(list, [msg(8)])
    expect(list.map((m) => m.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })
  test('older pages go in front, and a hole is filled where it belongs', () => {
    expect(mergeBySeq(range(51, 100), range(1, 50))).toHaveLength(100)
    expect(mergeBySeq([msg(1), msg(2), msg(5)], [msg(4), msg(3)]).map((m) => m.seq)).toEqual([1, 2, 3, 4, 5])
  })
  test('time never decides: a later seq with an earlier time still goes last', () => {
    const late = msg(2, { created_at: new Date(2020, 0, 1).toISOString() })
    expect(mergeBySeq([msg(1)], [late]).at(-1)).toBe(late)
  })
  test('nothing new gives back the same array, so nothing re-renders', () => {
    const list = range(1, 10)
    expect(mergeBySeq(list, [msg(3), msg(7)])).toBe(list)
    expect(mergeBySeq(list, [])).toBe(list)
  })
  test('thousands of messages stay quick', () => {
    const t = performance.now()
    let list = range(1, 5000)
    for (let i = 5001; i < 5300; i++) list = mergeBySeq(list, [msg(i)])
    expect(list).toHaveLength(5299)
    expect(performance.now() - t).toBeLessThan(500)
  })
})

describe('pending messages', () => {
  const p = (clientId: string) => ({ clientId, content: 'hi', at: 0, failed: false })
  test('settle drops exactly the ones the server has, matched by client_id', () => {
    expect(settle([p('client-3'), p('x')], [msg(3)]).map((q) => q.clientId)).toEqual(['x'])
  })
})

describe('the chat state', () => {
  test('live messages that came before the first page are merged, not lost, and has_more comes from the page', () => {
    let s = chatReducer(initialChat, { t: 'incoming', messages: [msg(52)] })
    s = chatReducer(s, { t: 'loaded', page: { messages: range(3, 51), has_more: true } })
    expect(s.messages.map((m) => m.seq)).toEqual([...Array.from({ length: 49 }, (_, i) => i + 3), 52])
    expect(s.hasMore).toBe(true)
    expect(s.status).toBe('ok')
  })
  test('a failed first load shows an error, but never over messages we already have', () => {
    expect(chatReducer(initialChat, { t: 'failed' }).status).toBe('error')
    const ok = chatReducer(initialChat, { t: 'loaded', page: { messages: [], has_more: false } })
    expect(chatReducer(ok, { t: 'failed' }).status).toBe('ok')
  })
  test('trim keeps the newest and says there are older ones', () => {
    const s = chatReducer({ ...initialChat, status: 'ok', messages: range(1, 450) }, { t: 'trim' })
    expect(s.messages).toHaveLength(100)
    expect(s.messages[0].seq).toBe(351)
    expect(s.hasMore).toBe(true)
  })
})

describe('text', () => {
  test('length counts characters, an emoji once', () => {
    expect(lengthOf('a😀b')).toBe(3)
  })
  test('what is sent keeps inner newlines and indentation, drops blank lines in front and space behind', () => {
    expect(cleanText('\n\n  \n  code\n\n  more  \n\n')).toBe('  code\n\n  more')
    expect(cleanText('   ')).toBe('')
  })
})

describe('mergeBySeq, a changed copy', () => {
  test('the newer copy of the same seq wins (an edit arrives later)', () => {
    const list = range(1, 5)
    const edited = msg(3, { content: 'edited' })
    const out = mergeBySeq(list, [edited])
    expect(out).not.toBe(list)
    expect(out.map((m) => m.content)).toEqual(['message 1', 'message 2', 'edited', 'message 4', 'message 5'])
    expect(list[2].content).toBe('message 3') // the old array is untouched
  })
  test('the last message too, and an equal copy parsed again changes nothing', () => {
    const list = range(1, 5)
    expect(mergeBySeq(list, [msg(5, { content: 'edited' })]).at(-1)?.content).toBe('edited')
    expect(mergeBySeq(list, [{ ...msg(2) }, { ...msg(5) }])).toBe(list)
  })
})

describe('edits and erasures', () => {
  test('an edit gives the message its new text and edited_at; an erase removes it', () => {
    const list = range(1, 3)
    const out = applyChanges(list, [{ id: 'id-2', content: 'new', edited_at: 'T' }])
    expect(out.map((m) => m.content)).toEqual(['message 1', 'new', 'message 3'])
    expect(out[1].edited_at).toBe('T')
    expect(applyChanges(out, [{ id: 'id-1', deleted_at: 'T' }]).map((m) => m.seq)).toEqual([2, 3])
  })
  test('what we do not hold, or already know, changes nothing (same array)', () => {
    const list = [msg(1, { content: 'a', edited_at: 'T' })]
    expect(applyChanges(list, [{ id: 'other', content: 'x' }, { id: 'id-1', content: 'a', edited_at: 'T' }, { id: 'nope', deleted_at: 'T' }])).toBe(list)
  })
  test('a copy of the whole message from /changes works as a change', () => {
    const edited = msg(1, { content: 'fixed', edited_at: 'T' })
    expect(applyChanges([msg(1)], [edited])[0].content).toBe('fixed')
  })
  test('the reducer applies changes and keeps the state when nothing changed', () => {
    const s = chatReducer(initialChat, { t: 'loaded', page: { messages: range(1, 2), has_more: false } })
    expect(chatReducer(s, { t: 'changes', changes: [{ id: 'id-1', deleted_at: 'T' }] }).messages).toHaveLength(1)
    expect(chatReducer(s, { t: 'changes', changes: [{ id: 'zzz', deleted_at: 'T' }] })).toBe(s)
  })
})

describe('edit time and the placeholder', () => {
  const sent = Date.UTC(2026, 11, 9, 10, 0, 0)
  test('minutes left round up and stop at zero', () => {
    expect(minutesLeft(sent, sent + 18 * 60_000)).toBe(42)
    expect(minutesLeft(sent, sent + 59 * 60_000 + 30_000)).toBe(1)
    expect(minutesLeft(sent, sent + 60 * 60_000)).toBe(0)
    expect(minutesLeft(sent, sent + 5 * 3_600_000)).toBe(0)
  })
  test('a long name is cut with an ellipsis, a short one is not; an emoji counts once', () => {
    expect(ellipsize('Priya', 30)).toBe('Priya')
    expect(ellipsize('a'.repeat(40), 30)).toBe(`${'a'.repeat(29)}…`)
    expect(ellipsize('😀'.repeat(31), 30)).toBe(`${'😀'.repeat(29)}…`)
  })
})
