import { act, renderHook } from '@testing-library/react'
import { beforeEach, expect, test } from 'vitest'
import type { Me } from '../session/session'
import { useSetupStep } from './useSetupStep'

const me = { id: 'u-1', username: 'user-abc12345' } as Me
beforeEach(() => localStorage.clear())

test('a first chat appearing while the person fills in the profile does not close setup', () => {
  const { result, rerender } = renderHook(({ ready }) => useSetupStep(ready), { initialProps: { ready: null as { me: Me; chatCount: number } | null } })
  expect(result.current[0]).toBe('done') // nothing decided before the data is here
  rerender({ ready: { me, chatCount: 0 } })
  expect(result.current[0]).toBe('profile')
  rerender({ ready: { me, chatCount: 1 } }) // someone wrote to them
  expect(result.current[0]).toBe('profile')
  act(() => result.current[1]('started')) // their own choice moves it on
  rerender({ ready: { me, chatCount: 2 } })
  expect(result.current[0]).toBe('started')
  act(() => result.current[1]('done'))
  expect(result.current[0]).toBe('done')
})

test('a person who already has chats never sees setup, and a later empty list does not bring it back', () => {
  const { result, rerender } = renderHook(({ n }) => useSetupStep({ me, chatCount: n }), { initialProps: { n: 2 } })
  expect(result.current[0]).toBe('done')
  rerender({ n: 0 })
  expect(result.current[0]).toBe('done')
})
