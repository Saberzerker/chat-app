import { expect, test, vi } from 'vitest'
import { claimAddress, clearAddress, closeModal, getRoute, navigate, openModal } from './route'

const settle = () => new Promise((r) => setTimeout(r, 60)) // jsdom answers history.back() a moment later

test('closing twice (double Esc, double tap, Esc during the sheet fly-off) goes back one step only', async () => {
  history.pushState(null, '', '/a')
  openModal({ kind: 'new-chat' })
  expect(getRoute().modal).not.toBeNull()
  closeModal()
  closeModal()
  closeModal()
  await settle()
  expect(location.pathname).toBe('/a') // not '/' or further
  expect(getRoute().modal).toBeNull()
  closeModal() // nothing open: nothing happens
  await settle()
  expect(location.pathname).toBe('/a')
})

test('going to a page while a close is under way ends on that page, and Back returns to where the dialog was opened', async () => {
  history.pushState(null, '', '/b')
  openModal({ kind: 'new-menu' })
  closeModal()
  navigate('/chats/x')
  await settle()
  expect(location.pathname).toBe('/chats/x')
  expect(getRoute().modal).toBeNull()
  history.back()
  await settle()
  expect(location.pathname).toBe('/b')
})

test('opening another dialog while a close is under way shows it, once', async () => {
  history.pushState(null, '', '/c')
  openModal({ kind: 'new-menu' })
  closeModal()
  openModal({ kind: 'new-chat' })
  await settle()
  expect(location.pathname).toBe('/c')
  expect(getRoute().modal).toEqual({ kind: 'new-chat' })
  closeModal()
  await settle()
  expect(getRoute().modal).toBeNull()
  expect(location.pathname).toBe('/c')
})

test('a chat address left by another person in this tab goes back to the list; the same person, or a link opened after logout, keeps it (P-20)', async () => {
  sessionStorage.clear()
  navigate('/chats/mine')
  claimAddress('alice') // first person in this tab: the address is theirs
  expect(getRoute().path).toBe('/chats/mine')
  claimAddress('alice') // session ran out, same person back
  expect(getRoute().path).toBe('/chats/mine')
  claimAddress('carol') // session ran out, someone else signed in
  expect(getRoute().path).toBe('/')
  clearAddress() // carol logs out, then opens a shared link and signs in as dave
  navigate('/chats/shared')
  claimAddress('dave')
  expect(getRoute().path).toBe('/chats/shared')
})

test('if the browser never answers, a close does not block everything forever', async () => {
  vi.useFakeTimers()
  history.pushState(null, '', '/d')
  openModal({ kind: 'new-chat' })
  const back = vi.spyOn(history, 'back').mockImplementation(() => {})
  closeModal()
  closeModal()
  expect(back).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(1100)
  closeModal() // allowed again
  expect(back).toHaveBeenCalledTimes(2)
  back.mockRestore()
  vi.useRealTimers()
})
