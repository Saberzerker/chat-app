import { expect, test } from 'vitest'
import { item } from '../chats/testData'
import { applyFilter } from './filter'

const chats = [item('a', { unread_count: 2, folder_ids: ['f1'] }), item('b', { type: 'group', folder_ids: ['f1', 'f2'] }), item('c')]
const ids = (f: string) => applyFilter(chats, f).map((c) => c.id)

test('each filter keeps the right chats', () => {
  expect(ids('all')).toEqual(['a', 'b', 'c'])
  expect(ids('unread')).toEqual(['a'])
  expect(ids('groups')).toEqual(['b'])
  expect(ids('f1')).toEqual(['a', 'b'])
  expect(ids('f2')).toEqual(['b'])
  expect(ids('gone')).toEqual([])
})
