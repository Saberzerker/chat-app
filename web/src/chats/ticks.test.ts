import { describe, expect, it } from 'vitest'
import { cursorsOf, raiseSeen, tickOf } from './ticks'

const at = 1000
const c = (delivered: number, read: number, joinedAt = 0) => ({ delivered, read, joinedAt })

describe('tickOf', () => {
  it('is sent when nobody counts', () => expect(tickOf(at, 5, [])).toBe('sent'))
  it('1-1 goes sent, delivered, read', () => {
    expect(tickOf(at, 5, [c(4, 4)])).toBe('sent')
    expect(tickOf(at, 5, [c(5, 4)])).toBe('delivered')
    expect(tickOf(at, 5, [c(5, 5)])).toBe('read')
  })
  it('a group fills only when everyone has read', () => {
    expect(tickOf(at, 5, [c(5, 5), c(5, 4)])).toBe('delivered')
    expect(tickOf(at, 5, [c(5, 5), c(4, 0)])).toBe('sent')
    expect(tickOf(at, 5, [c(5, 5), c(9, 9)])).toBe('read')
  })
  it('ignores someone who joined after it was sent', () => expect(tickOf(at, 5, [c(5, 5), c(0, 0, 2000)])).toBe('read'))
})

describe('cursorsOf', () => {
  it('leaves me out and takes the higher cursor', () => {
    const members = [
      { id: 'me', username: 'm', display_name: 'M', role: 'member', delivered_seq: 9, read_seq: 9 },
      { id: 'b', username: 'b', display_name: 'B', role: 'member', delivered_seq: 2, read_seq: 1, joined_at: '1970-01-01T00:00:01Z' },
    ]
    expect(cursorsOf(members, 'me', new Map([['b', { delivered: 3, read: 0 }]]))).toEqual([{ delivered: 3, read: 1, joinedAt: 1000 }])
  })
})

describe('raiseSeen', () => {
  const seen = new Map([['b', { delivered: 3, read: 2 }]])
  it('raises and adds, never lowers', () => {
    const out = raiseSeen(seen, [{ id: 'b', delivered: 5, read: 1 }, { id: 'c', delivered: 1, read: 0 }])
    expect([...out]).toEqual([['b', { delivered: 5, read: 2 }], ['c', { delivered: 1, read: 0 }]])
  })
  it('is the same map when nothing rises', () => expect(raiseSeen(seen, [{ id: 'b', delivered: 3, read: 2 }])).toBe(seen))
})
