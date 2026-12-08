import { expect, test, vi } from 'vitest'
import { ApiError, getConversation } from '../api/api'
import { item, msg } from '../chats/testData'
import { learnGroups } from './useAppData'

vi.mock('../api/api', async (real) => ({ ...(await real<object>()), getConversation: vi.fn() }))

test('a group is asked once per writer, even one who has left; a failed ask is tried again', async () => {
  const ask = vi.mocked(getConversation)
  const chats = (writer: string) => [item('g1', { type: 'group', other_user: null, last_message: msg(5, { sender_id: writer }) })]
  ask.mockRejectedValueOnce(new ApiError(503)).mockResolvedValue({ id: 'g1', type: 'group', name: 'Crew', members: [] })
  await learnGroups(chats('gone'))
  await learnGroups(chats('gone'))
  await learnGroups(chats('gone'))
  expect(ask).toHaveBeenCalledTimes(2)
  await learnGroups(chats('other'))
  expect(ask).toHaveBeenCalledTimes(3)
})
