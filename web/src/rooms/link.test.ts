import { expect, test } from 'vitest'
import { chatIdFromLink, inviteLinkFor } from './link'

const id = '0b8f6c1e-4a52-4d0e-9c1b-7a6f3e2d1c0a'

test('the link we make is read back to the same chat', () => {
  expect(chatIdFromLink(inviteLinkFor(id))).toBe(id)
})

test('a pasted link may have spaces, a path only, a query or a different case', () => {
  expect(chatIdFromLink(`  https://chat.example/chats/${id}?x=1 `)).toBe(id)
  expect(chatIdFromLink(`/chats/${id.toUpperCase()}`)).toBe(id)
})

test('anything else is not an invite link', () => {
  for (const bad of ['', 'hello', 'https://chat.example/chats/', `https://chat.example/other/${id}`, `https://chat.example/chats/${id}x`]) {
    expect(chatIdFromLink(bad)).toBeNull()
  }
})
