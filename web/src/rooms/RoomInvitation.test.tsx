import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { ApiError } from '../api/api'
import { AppCtx } from '../app/context'
import * as live from '../chats/realtime'
import * as api from './api'
import { JoinRequests } from './JoinRequests'
import { RoomInvitation } from './RoomInvitation'

vi.mock('./api')
const reloadChats = vi.fn()
const ctx = { me: { id: 'me' }, chats: [], reloadChats, markRead: () => {} } as never
const repo = { owner: 'acme', name: 'router', owner_verified: false }
const pre = (o: Partial<api.RoomPreview> = {}): api.RoomPreview => ({ id: 'r1', type: 'repo', repo, is_member: false, request_status: 'none', ...o })
const req = (id: string, name: string): api.JoinRequest => ({ id, conversation_id: 'r1', user: { id: `u-${id}`, username: name.toLowerCase(), display_name: name }, status: 'pending', created_at: new Date().toISOString(), decided_at: null })

// Capture the live handlers so a test can play the server's announcements.
let joinHandlers: ((e: live.JoinEvent) => void)[] = []
beforeEach(() => {
  vi.resetAllMocks()
  joinHandlers = []
  vi.spyOn(live, 'onJoinRequest').mockImplementation((fn) => (joinHandlers.push(fn), () => {}))
  vi.spyOn(live, 'onUp').mockReturnValue(() => {})
  vi.mocked(api.previewRepo).mockRejectedValue(new ApiError(503)) // no repo card: the name alone shows
})
const emit = (status: string) => act(() => joinHandlers.forEach((f) => f({ request_id: 'q1', conversation_id: 'r1', user_id: 'me', status })))
const invitation = (onMember = vi.fn()) =>
  render(
    <AppCtx.Provider value={ctx}>
      <RoomInvitation id="r1" back={null} onMember={onMember} missing={<p>not there</p>} />
    </AppCtx.Provider>,
  )

test('a non-member sees only the repo name and Ask to join, asks, and can withdraw', async () => {
  vi.mocked(api.getRoomPreview).mockResolvedValue(pre())
  vi.mocked(api.askToJoin).mockResolvedValue(req('q1', 'Me'))
  vi.mocked(api.withdrawJoinRequest).mockResolvedValue()
  const user = userEvent.setup()
  invitation()
  expect(await screen.findByText('acme/router')).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: /messages/i })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Ask to join' }))
  expect(api.askToJoin).toHaveBeenCalledWith('r1')
  expect(await screen.findAllByText('Request sent')).not.toHaveLength(0)
  await user.click(screen.getByRole('button', { name: 'Withdraw request' }))
  expect(api.withdrawJoinRequest).toHaveBeenCalledWith('r1', 'q1')
  expect(await screen.findByRole('button', { name: 'Ask to join' })).toBeInTheDocument()
})

test('an approval announced live opens the room: the list reloads and the preview now says member', async () => {
  vi.mocked(api.getRoomPreview).mockResolvedValueOnce(pre({ request_status: 'pending', request_id: 'q1' })).mockResolvedValue(pre({ is_member: true }))
  const onMember = vi.fn()
  invitation(onMember)
  await screen.findAllByText('Request sent')
  expect(onMember).not.toHaveBeenCalled()
  await emit('approved')
  await vi.waitFor(() => expect(onMember).toHaveBeenCalled())
  expect(reloadChats).toHaveBeenCalled()
})

test('a declined request says when asking again is possible, and does not allow asking now', async () => {
  vi.mocked(api.getRoomPreview).mockResolvedValue(pre({ request_status: 'declined', can_ask_again_at: '2026-12-20T10:00:00Z' }))
  const user = userEvent.setup()
  invitation()
  expect(await screen.findByText(/You can ask again on/)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Ask to join' }))
  expect(api.askToJoin).not.toHaveBeenCalled()
})

test('asking too often is said plainly', async () => {
  vi.mocked(api.getRoomPreview).mockResolvedValue(pre())
  vi.mocked(api.askToJoin).mockRejectedValue(new ApiError(429))
  const user = userEvent.setup()
  invitation()
  await user.click(await screen.findByRole('button', { name: 'Ask to join' }))
  expect(await screen.findByText(/lot of requests/)).toBeInTheDocument()
})

test('a chat that is no repo room is simply not there', async () => {
  vi.mocked(api.getRoomPreview).mockRejectedValue(new ApiError(404))
  invitation()
  expect(await screen.findByText('not there')).toBeInTheDocument()
})

test('admins approve or decline; a request another admin already decided just disappears; new ones arrive live', async () => {
  vi.mocked(api.listJoinRequests).mockResolvedValue({ items: [req('a', 'Ravi'), req('b', 'Kira'), req('c', 'Nia')] })
  vi.mocked(api.decideJoinRequest).mockResolvedValueOnce(req('a', 'Ravi')).mockRejectedValueOnce(new ApiError(409))
  const user = userEvent.setup()
  render(<JoinRequests id="r1" repo="acme/router" />)
  expect(await screen.findByText('Ravi')).toBeInTheDocument()
  expect(screen.getByText(/3 waiting/)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Approve Ravi' }))
  expect(api.decideJoinRequest).toHaveBeenCalledWith('r1', 'a', 'approved')
  await vi.waitFor(() => expect(screen.queryByText('Ravi')).toBeNull())
  vi.mocked(api.listJoinRequests).mockResolvedValue({ items: [req('c', 'Nia')] }) // what the server says once Kira was decided elsewhere
  await user.click(screen.getByRole('button', { name: 'Decline Kira' }))
  expect(api.decideJoinRequest).toHaveBeenLastCalledWith('r1', 'b', 'declined')
  await vi.waitFor(() => expect(screen.queryByText('Kira')).toBeNull())
  expect(screen.getByText('Nia')).toBeInTheDocument()
  vi.mocked(api.listJoinRequests).mockResolvedValue({ items: [req('c', 'Nia'), req('d', 'Omar')] })
  await emit('pending')
  expect(await screen.findByText('Omar')).toBeInTheDocument()
})
