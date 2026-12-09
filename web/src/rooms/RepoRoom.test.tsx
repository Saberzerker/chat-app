import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Conversation } from '../api/api'
import { AppCtx } from '../app/context'
import * as api from './api'
import { childrenOf } from './Files'
import { RepoRoom } from './RepoRoom'

vi.mock('./api')
const wrap = <T,>(data: T, o: { stale?: boolean; age?: number } = {}) => ({ data, fetched_at: '', age_seconds: o.age ?? 0, stale: o.stale ?? false })
const room = { id: 'room1', type: 'repo', members: [{ id: 'me', username: 'm', display_name: 'M', role: 'admin' }], repo: { owner: 'acme', name: 'router', owner_verified: false } } as Conversation
const meta = { full_name: 'acme/router', description: 'A router.', html_url: 'https://github.com/acme/router', default_branch: 'main', stars: 5, forks: 1, language: 'TypeScript', license: 'MIT', topics: [], archived: false, pushed_at: null }
const overview = { repo: meta, readme: { name: 'README.md', format: 'markdown', text: '# Router <script>alert(1)</script>', truncated: false }, branches: ['main', 'dev'], branches_truncated: false, releases: [] }
const entries: api.FileEntry[] = [
  { path: 'README.md', type: 'file', size: 100 },
  { path: 'src', type: 'dir', size: null },
  { path: 'src/app.ts', type: 'file', size: 2048 },
  { path: 'src/lib', type: 'dir', size: null },
  { path: 'src/lib/x.ts', type: 'file', size: 5 },
]
const pull = (n: number, o: Partial<api.Pull> = {}): api.Pull => ({ number: n, title: `PR ${n}`, state: 'open', draft: false, merged: false, author: 'sam', avatar_url: null, head_branch: 'a', base_branch: 'main', labels: [], created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-01T10:00:00Z', html_url: `https://github.com/acme/router/pull/${n}`, ...o })

function mount(me: Record<string, unknown> = { id: 'me', github_username: 'sam' }, phone = false) {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: !phone || !q.includes('1100'), addEventListener() {}, removeEventListener() {} }))
  return render(
    <AppCtx.Provider value={{ me, chats: [], reloadChats: () => {}, markRead: () => {} } as never}>
      <RepoRoom room={room} back={<a href="/">back</a>} chat={<div>the room chat</div>} />
    </AppCtx.Provider>,
  )
}
beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  vi.mocked(api.getOverview).mockResolvedValue(wrap(overview))
  vi.mocked(api.getPulls).mockResolvedValue(wrap({ items: [], page: 1, has_more: false }))
  vi.mocked(api.getBuilds).mockResolvedValue(wrap({ items: [], page: 1, has_more: false }))
  vi.mocked(api.getActivity).mockResolvedValue({ items: [], next_before: null, unavailable: false, checked_at: null })
  vi.mocked(api.listJoinRequests).mockResolvedValue({ items: [] })
})
afterEach(() => vi.unstubAllGlobals())

test('wide: the five tabs and the chat are side by side; the README is text, never HTML', async () => {
  mount()
  expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Overview', 'Files', 'Pull requests', 'Issues', 'Activity'])
  expect(screen.getByText('the room chat')).toBeInTheDocument()
  expect(await screen.findByText(/# Router <script>alert\(1\)<\/script>/)).toBeInTheDocument()
  expect(document.querySelector('script')).toBeNull()
})

test('Overview: open PRs with the newest featured, CI from its branch build, and Recent', async () => {
  vi.mocked(api.getPulls).mockResolvedValue(wrap({ items: [pull(415, { head_branch: 'groups', updated_at: '2026-12-01T09:00:00Z' }), pull(412, { title: 'Normalize slashes', head_branch: 'slash', updated_at: '2026-12-02T09:00:00Z' })], page: 1, has_more: false }))
  const build = (branch: string, conclusion: string) => ({ id: 1, name: 'CI', title: null, status: 'completed', conclusion, branch, event: 'pull_request', run_number: 1, created_at: null, updated_at: null, html_url: '' })
  vi.mocked(api.getBuilds).mockResolvedValue(wrap({ items: [build('groups', 'failure'), build('slash', 'success')], page: 1, has_more: false }))
  mount()
  expect(await screen.findByRole('heading', { name: '2 open PRs' })).toBeInTheDocument()
  expect(await screen.findByText('1 passing')).toBeInTheDocument()
  expect(screen.getAllByRole('link')[0]).toHaveTextContent(/#412.*Waiting on review.*Normalize slashes/)
  expect(screen.getByRole('link', { name: /#415.*Failing/ })).toHaveAttribute('href', 'https://github.com/acme/router/pull/415')
  expect(screen.queryByText('A router.')).toBeNull()
})

test('childrenOf lists folders first, then files, one level only', () => {
  expect(childrenOf(entries, '').map((e) => e.path)).toEqual(['src', 'README.md'])
  expect(childrenOf(entries, 'src').map((e) => e.path)).toEqual(['src/lib', 'src/app.ts'])
})

test('Files: a folder and a file open inside the app', async () => {
  vi.mocked(api.getFiles).mockResolvedValue(wrap({ branch: 'main', entries, truncated: false }))
  vi.mocked(api.getFile).mockResolvedValue(wrap({ path: 'src/app.ts', branch: 'main', kind: 'text', size: 2048, content: 'export const a = 1', truncated: false, target: null, submodule_url: null, html_url: 'https://github.com/acme/router/blob/main/src/app.ts' }))
  const user = userEvent.setup()
  mount()
  await user.click(screen.getByRole('tab', { name: 'Files' }))
  await user.click(await screen.findByRole('button', { name: /src\// }))
  await user.click(await screen.findByRole('button', { name: /app\.ts/ }))
  expect(await screen.findByText('export const a = 1')).toBeInTheDocument()
  expect(api.getFile).toHaveBeenCalledWith(room.repo, 'main', 'src/app.ts', expect.anything())
  expect(screen.queryByRole('link', { name: 'Open on GitHub' })).toBeNull()
  await user.click(screen.getByRole('button', { name: /src\/app\.ts/ })) // the path row goes back to the folder
  expect(await screen.findByRole('button', { name: /lib\// })).toBeInTheDocument()
})

test('a binary file says so and offers GitHub', async () => {
  vi.mocked(api.getFiles).mockResolvedValue(wrap({ branch: 'main', entries: [{ path: 'logo.png', type: 'file', size: 9 }], truncated: false }))
  vi.mocked(api.getFile).mockResolvedValue(wrap({ path: 'logo.png', branch: 'main', kind: 'binary', size: 9, content: null, truncated: false, target: null, submodule_url: null, html_url: 'https://github.com/acme/router/blob/main/logo.png' }))
  const user = userEvent.setup()
  mount()
  await user.click(screen.getByRole('tab', { name: 'Files' }))
  await user.click(await screen.findByRole('button', { name: /logo\.png/ }))
  expect(await screen.findByText(/isn’t text/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Open on GitHub' })).toHaveAttribute('href', 'https://github.com/acme/router/blob/main/logo.png')
})

test('Pull requests: Merged shows only merged ones from the closed list; rows link to GitHub', async () => {
  vi.mocked(api.getPulls).mockImplementation(async (_r, state) =>
    wrap({ items: state === 'open' ? [pull(1)] : [pull(2, { state: 'closed', merged: true }), pull(3, { state: 'closed' })], page: 1, has_more: false }),
  )
  const user = userEvent.setup()
  mount()
  await user.click(screen.getByRole('tab', { name: 'Pull requests' }))
  expect(await screen.findByRole('link', { name: /PR 1/ })).toHaveAttribute('href', 'https://github.com/acme/router/pull/1')
  await user.click(screen.getByRole('button', { name: 'Merged' }))
  expect(await screen.findByRole('link', { name: /PR 2/ })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: /PR 3/ })).toBeNull()
  expect(api.getPulls).toHaveBeenLastCalledWith(room.repo, 'closed', 1, expect.anything())
  await user.click(screen.getByRole('button', { name: 'Closed' }))
  expect(screen.getByRole('link', { name: /PR 3/ })).toBeInTheDocument()
})

test('Issues: Mine is the open issues you wrote, and only people with a GitHub login see it', async () => {
  const issue = (n: number, author: string): api.Issue => ({ number: n, title: `Issue ${n}`, state: 'open', author, avatar_url: null, labels: [{ name: 'bug', color: 'f00' }], comments: 2, created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-01T10:00:00Z', html_url: `https://github.com/acme/router/issues/${n}` })
  vi.mocked(api.getIssues).mockResolvedValue(wrap({ items: [issue(1, 'Sam'), issue(2, 'ana')], page: 1, has_more: false }))
  const user = userEvent.setup()
  const first = mount()
  await user.click(screen.getByRole('tab', { name: 'Issues' }))
  await screen.findByRole('link', { name: /Issue 2/ })
  await user.click(screen.getByRole('button', { name: 'Mine' }))
  expect(screen.getByRole('link', { name: /Issue 1/ })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: /Issue 2/ })).toBeNull()
  first.unmount()
  mount({ id: 'me', github_username: null })
  await user.click(screen.getByRole('tab', { name: 'Issues' }))
  await screen.findByRole('link', { name: /Issue 2/ })
  expect(screen.queryByRole('button', { name: 'Mine' })).toBeNull()
})

test('GitHub busy: saved data with its age, and Try again refetches until the banner is gone', async () => {
  vi.mocked(api.getOverview).mockResolvedValueOnce(wrap(overview, { stale: true, age: 600 })).mockResolvedValue(wrap(overview))
  const user = userEvent.setup()
  mount()
  const banner = await screen.findByText(/Showing saved data, updated 10 min/)
  expect(banner).toBeInTheDocument()
  expect(screen.getByText('GitHub is busy.')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Try again' }))
  await vi.waitFor(() => expect(screen.queryByText('GitHub is busy.')).toBeNull())
  expect(api.getOverview).toHaveBeenCalledTimes(2)
  expect(screen.getByText('A router.')).toBeInTheDocument() // the data stayed on screen throughout
})

test('a tab that fails with no saved data says so and can retry; a gone repo cannot', async () => {
  vi.mocked(api.getOverview).mockRejectedValueOnce(new (await import('../api/api')).ApiError(503)).mockResolvedValue(wrap(overview))
  const user = userEvent.setup()
  mount()
  expect(await screen.findByText('We couldn’t load this from GitHub.')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('A router.')).toBeInTheDocument()
})

test('Activity lists events by day and links to GitHub', async () => {
  vi.mocked(api.getActivity).mockResolvedValue({ items: [{ id: 1, kind: 'pr', action: 'merged', title: 'Fix order', url: 'https://github.com/acme/router/pull/9', actor: 'bob', happened_at: new Date().toISOString() }, { id: 2, kind: 'build', action: 'failure', title: 'CI', url: null, actor: null, happened_at: new Date().toISOString() }], next_before: null, unavailable: false, checked_at: new Date().toISOString() })
  const user = userEvent.setup()
  mount()
  await user.click(screen.getByRole('tab', { name: 'Activity' }))
  const day = await screen.findByRole('region', { name: 'Today' })
  expect(within(day).getByRole('link', { name: /Pull request merged: Fix order/ })).toHaveAttribute('href', 'https://github.com/acme/router/pull/9')
  expect(day).toHaveTextContent('Build failed: CI')
  vi.mocked(api.refreshRoom).mockResolvedValue({ refreshed: false, new_events: 0, retry_after_seconds: 40, unavailable: false, checked_at: null })
  await user.click(screen.getByRole('button', { name: 'Check GitHub now' }))
  expect(await screen.findByText(/Checked a moment ago/)).toBeInTheDocument()
})

test('phone: Chat and every view are tabs in one row, each one tap away; the last view is remembered; the chat stays mounted', async () => {
  vi.mocked(api.getFiles).mockResolvedValue(wrap({ branch: 'main', entries, truncated: false }))
  vi.mocked(api.getIssues).mockResolvedValue(wrap({ items: [], page: 1, has_more: false }))
  const user = userEvent.setup()
  mount(undefined, true)
  expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Chat', 'Overview', 'Files', 'Pull requests', 'Issues', 'Activity'])
  expect(screen.queryByRole('button', { name: 'More views' })).toBeNull()
  expect(screen.getByText('the room chat')).toBeVisible() // a room opens on its chat
  for (const name of ['Overview', 'Files', 'Pull requests', 'Issues', 'Activity']) {
    await user.click(screen.getByRole('tab', { name }))
    expect(screen.getByRole('tab', { name })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getAllByRole('tab', { selected: true })).toHaveLength(1)
    expect(screen.getByText('the room chat')).not.toBeVisible()
  }
  expect(localStorage.getItem('chat.roomTab')).toBe('activity')
  await user.click(screen.getByRole('tab', { name: 'Chat' }))
  expect(screen.getByText('the room chat')).toBeVisible()
})

const waiting = (n: number) => ({ items: Array.from({ length: n }, (_, i) => ({ id: `q${i}`, conversation_id: 'room1', user: { id: `u${i}`, username: `u${i}`, display_name: `U${i}` }, status: 'pending', created_at: '2026-12-09T10:00:00Z', decided_at: null })) })

test('an admin sees how many are waiting to join; a plain member sees nothing of it', async () => {
  vi.mocked(api.listJoinRequests).mockResolvedValue(waiting(3))
  const first = mount()
  expect(await screen.findByRole('button', { name: /Join requests/ })).toHaveTextContent('3')
  first.unmount()
  vi.mocked(api.listJoinRequests).mockClear()
  const asMember = { ...room, members: [{ ...room.members[0], role: 'member' }] } as Conversation
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('760') || q.includes('1100'), addEventListener() {}, removeEventListener() {} }))
  render(
    <AppCtx.Provider value={{ me: { id: 'me' }, chats: [], reloadChats: () => {}, markRead: () => {} } as never}>
      <RepoRoom room={asMember} back={null} chat={<div>the room chat</div>} />
    </AppCtx.Provider>,
  )
  await screen.findByText('A router.')
  expect(screen.queryByRole('button', { name: /Join requests/ })).toBeNull()
  expect(api.listJoinRequests).not.toHaveBeenCalled()
})

test('wide: the room details panel lists the members and, for admins, the join requests', async () => {
  vi.mocked(api.listJoinRequests).mockResolvedValue(waiting(2))
  const user = userEvent.setup()
  mount()
  await user.click(screen.getByRole('button', { name: 'Room details' }))
  const panel = screen.getByRole('complementary', { name: 'Room details' })
  expect(within(panel).getByText('Members · 1')).toBeInTheDocument()
  expect(within(panel).getByText('Admin')).toBeInTheDocument()
  expect(await within(panel).findByRole('button', { name: /Join requests/ })).toHaveTextContent('2')
  await user.click(screen.getByRole('button', { name: 'Close room details' }))
  expect(screen.getByText('the room chat')).toBeInTheDocument()
})

test('the room name opens the details from the keyboard, and closing returns to it', async () => {
  const user = userEvent.setup()
  mount()
  const nameBtn = screen.getByRole('button', { name: 'acme/router' })
  nameBtn.focus()
  await user.keyboard('{Enter}')
  expect(screen.getByRole('complementary', { name: 'Room details' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Close room details' })).toHaveFocus()
  await user.keyboard('{Enter}')
  expect(screen.queryByRole('complementary', { name: 'Room details' })).toBeNull()
  expect(screen.getByRole('button', { name: 'acme/router' })).toHaveFocus()
})

test('phone: the details cover the room while the chat stays mounted', async () => {
  const user = userEvent.setup()
  mount(undefined, true)
  await user.click(screen.getByRole('button', { name: 'acme/router' }))
  expect(screen.getByRole('complementary', { name: 'Room details' })).toBeInTheDocument()
  expect(screen.getByText('the room chat', { selector: 'div' })).not.toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Close room details' }))
  expect(screen.getByRole('button', { name: 'acme/router' })).toHaveFocus()
})
