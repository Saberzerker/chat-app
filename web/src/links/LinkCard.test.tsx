import { render, screen } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { cardLink } from './githubLink'
import { LinkCard } from './LinkCard'

const get = vi.hoisted(() => vi.fn())
// A plain function for the refusal: vitest's spy reports a rejected promise it returned as an unhandled error, even when the caller handles it.
const refuse = vi.hoisted(() => ({ on: false, calls: 0 }))
vi.mock('../api/api', async (orig) => {
  const api = await orig<typeof import('../api/api')>()
  return { ...api, getLinkPreview: (u: string) => (refuse.on ? (refuse.calls++, Promise.reject(new api.ApiError(404))) : get(u)) }
})
const answer = (kind: string, number: number | null) => ({ data: { kind, number, repo: { full_name: 'octo/cat', description: 'A cat', language: 'Go', stars: 3 } }, stale: false })
beforeEach(() => (get.mockReset(), (refuse.on = false), (refuse.calls = 0)))

test('which links get a card: repo, pull request and issue only', () => {
  expect(cardLink('see https://github.com/octo/cat')).toBe('https://github.com/octo/cat')
  expect(cardLink('[pr](https://github.com/octo/cat/pull/12)')).toBe('https://github.com/octo/cat/pull/12')
  expect(cardLink('**https://github.com/octo/cat/issues/7/**')).toBe('https://github.com/octo/cat/issues/7/')
  for (const s of ['https://github.com/octo/cat/blob/main/a.ts', 'https://github.com/octo', 'https://example.com/octo/cat', 'https://github.com.evil.dev/octo/cat', 'http://github.com/octo/cat', 'no link', '`https://github.com/octo/cat`'])
    expect(cardLink(s)).toBeNull()
})

test('a pull request link shows its card with the number', async () => {
  get.mockResolvedValue(answer('pull', 12))
  render(<LinkCard content="look https://github.com/octo/pr-card/pull/12" />)
  const card = await screen.findByRole('link', { name: /octo\/cat/ })
  expect(card).toHaveAttribute('href', 'https://github.com/octo/pr-card/pull/12')
  expect(card).toHaveTextContent('Pull request #12')
  expect(card).toHaveTextContent('3 stars')
})

test('an issue and a repo link show theirs', async () => {
  get.mockResolvedValueOnce(answer('issue', 4)).mockResolvedValueOnce(answer('repo', null))
  const a = render(<LinkCard content="https://github.com/octo/issue-card/issues/4" />)
  expect(await screen.findByText('Issue #4')).toBeInTheDocument()
  a.unmount()
  render(<LinkCard content="https://github.com/octo/repo-card" />)
  expect(await screen.findByText('Repository')).toBeInTheDocument()
})

test('other links and a refused preview show no card', async () => {
  render(<LinkCard content="https://example.com/x" />)
  expect(get).not.toHaveBeenCalled()
  refuse.on = true
  render(<LinkCard content="https://github.com/octo/private" />)
  await new Promise((r) => setTimeout(r, 20))
  expect(refuse.calls).toBe(1)
  await new Promise((r) => setTimeout(r, 20))
  expect(screen.queryByRole('link')).toBeNull()
})
