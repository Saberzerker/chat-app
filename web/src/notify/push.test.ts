import { beforeEach, expect, test, vi } from 'vitest'
import { ApiError, deviceSeen, registerDevice } from '../api/api'
import { firebaseKeys } from './config'
import { enablePush, saveChoice, savedChoice, shouldAsk, startPresence, SEEN_MS, type PushIO } from './push'

vi.mock('../api/api', async (real) => ({ ...(await real<object>()), registerDevice: vi.fn(), deviceSeen: vi.fn() }))
const keys = { apiKey: 'a', projectId: 'p', messagingSenderId: 's', appId: 'i', vapidKey: 'v' }
const io = (perm: NotificationPermission = 'granted'): PushIO & { token: ReturnType<typeof vi.fn> } => ({ permission: vi.fn().mockResolvedValue(perm), token: vi.fn().mockResolvedValue('tok') })
const setPermission = (p: NotificationPermission) => vi.stubGlobal('Notification', { permission: p })

beforeEach(() => {
  localStorage.clear()
  setPermission('default')
  Object.defineProperty(navigator, 'serviceWorker', { value: {}, configurable: true })
  vi.mocked(registerDevice).mockReset().mockResolvedValue({ id: 'd1', push_available: true })
  vi.mocked(deviceSeen).mockReset().mockResolvedValue(undefined)
})

test('all five keys are needed, or there is no web push', () => {
  const env = { VITE_FIREBASE_API_KEY: 'a', VITE_FIREBASE_PROJECT_ID: 'p', VITE_FIREBASE_MESSAGING_SENDER_ID: 's', VITE_FIREBASE_APP_ID: 'i', VITE_FIREBASE_VAPID_KEY: 'v' }
  expect(firebaseKeys(env)).toEqual(keys)
  expect(firebaseKeys({ ...env, VITE_FIREBASE_VAPID_KEY: '' })).toBeNull()
  expect(firebaseKeys({})).toBeNull()
})

test('the prompt shows once: not without keys, not after a choice, not once the browser was asked', () => {
  expect(shouldAsk('me', keys)).toBe(true)
  expect(shouldAsk('me', null)).toBe(false)
  saveChoice('me', 'later')
  expect(shouldAsk('me', keys)).toBe(false)
  localStorage.clear()
  setPermission('denied')
  expect(shouldAsk('me', keys)).toBe(false)
})

test('turning on asks the browser, registers the token and remembers it; a refusal registers nothing', async () => {
  const ok = io()
  expect(await enablePush('me', keys, ok)).toBe('on')
  expect(registerDevice).toHaveBeenCalledWith('tok')
  expect(savedChoice('me')).toBe('on')
  expect(await enablePush('me', keys, io('denied'))).toBe('denied')
  expect(registerDevice).toHaveBeenCalledTimes(1)
  expect(await enablePush('me', null, ok)).toBe('off')
  vi.mocked(registerDevice).mockRejectedValueOnce(new ApiError(0))
  expect(await enablePush('me', keys, ok)).toBe('failed')
})

test('while open, the device is reported seen now and every minute; a 404 forgets the device', async () => {
  vi.useFakeTimers()
  setPermission('granted')
  saveChoice('me', 'on')
  localStorage.setItem('chat.device.me', 'd1')
  const stop = startPresence('me', keys, io())
  await vi.advanceTimersByTimeAsync(0)
  expect(deviceSeen).toHaveBeenCalledWith('d1')
  await vi.advanceTimersByTimeAsync(SEEN_MS)
  expect(deviceSeen).toHaveBeenCalledTimes(2)
  vi.mocked(deviceSeen).mockRejectedValueOnce(new ApiError(404))
  await vi.advanceTimersByTimeAsync(SEEN_MS)
  expect(localStorage.getItem('chat.device.me')).toBeNull()
  stop()
  await vi.advanceTimersByTimeAsync(SEEN_MS * 3)
  expect(deviceSeen).toHaveBeenCalledTimes(3)
  vi.useRealTimers()
})

test('a browser that allowed notifications but has no device here registers quietly; without a choice nothing is sent', async () => {
  setPermission('granted')
  startPresence('me', keys, io())()
  expect(deviceSeen).not.toHaveBeenCalled()
  saveChoice('me', 'on')
  const stop = startPresence('me', keys, io())
  await vi.waitFor(() => expect(deviceSeen).toHaveBeenCalledWith('d1'))
  stop()
})
