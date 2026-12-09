import { render, screen } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { ApiError, getGithubProfile, type GithubProfile } from '../api/api'
import { GithubSection } from './GithubSection'
import { heatLevel } from './heat'

vi.mock('../api/api', async (real) => ({ ...(await real<object>()), getGithubProfile: vi.fn() }))

const days = Array.from({ length: 10 }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, '0')}`, count: i === 4 ? 9 : i }))
const profile: GithubProfile = {
  data: {
    login: 'priya',
    html_url: 'https://github.com/priya',
    created_at: '2019-03-04T10:00:00Z',
    followers: 12,
    public_repos: 8,
    contributions_total: 45,
    days,
    languages: [
      { name: 'TypeScript', percent: 62 },
      { name: 'Java', percent: 30 },
      { name: 'CSS', percent: 5 },
      { name: 'Go', percent: 3 },
    ],
  },
  fetched_at: '2026-12-09T10:00:00Z',
  age_seconds: 600,
  stale: false,
}

beforeEach(() => {
  vi.mocked(getGithubProfile).mockReset().mockResolvedValue(profile)
})

test('heatLevel quarters the busiest day and keeps empty days at 0', () => {
  expect([0, 1, 3, 5, 6, 10].map((c) => heatLevel(c, 10))).toEqual([0, 1, 2, 2, 3, 4])
  expect(heatLevel(0, 0)).toBe(0)
})

test('shows the follow link, the stats, the top three languages and a text alternative for the calendar', async () => {
  const { container } = render(<GithubSection id="u2" />)
  const link = await screen.findByRole('link', { name: /Follow on GitHub.*opens in a new tab/ })
  expect(link).toHaveAttribute('href', 'https://github.com/priya')
  expect(link).toHaveAttribute('target', '_blank')
  expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  expect(screen.getByText('45 contributions in the past year')).toBeInTheDocument()
  expect(screen.getByRole('img', { name: 'Contributions by day for the past year. Busiest day Nov 5, 2026, with 9 contributions.' })).toBeInTheDocument()
  expect(screen.getByText('12 followers')).toBeInTheDocument()
  expect(screen.getByText('8 public repos')).toBeInTheDocument()
  expect(screen.getByText('On GitHub since Mar 4, 2019')).toBeInTheDocument()
  expect(screen.getByText('TypeScript', { exact: true })).toBeInTheDocument()
  expect(screen.queryByText('Go')).toBeNull() // only the top three
  expect(container.querySelector('[title="2026-11-05: 9"]')).toHaveClass('hm-4')
  expect(container.querySelector('[title="2026-11-02: 1"]')).toHaveClass('hm-1')
  expect(container.querySelectorAll('.hm-pad')).toHaveLength(0) // 2026-11-01 is a Sunday
})

test('saved data shows how old it is; fresh data shows no age', async () => {
  vi.mocked(getGithubProfile).mockResolvedValue({ ...profile, stale: true, age_seconds: 7300 })
  const { unmount } = render(<GithubSection id="u2" />)
  expect(await screen.findByText('Updated 2 hours ago')).toBeInTheDocument()
  unmount()
  vi.mocked(getGithubProfile).mockResolvedValue(profile)
  render(<GithubSection id="u2" />)
  expect(await screen.findByRole('link', { name: /Follow on GitHub/ })).toBeInTheDocument()
  expect(screen.queryByText(/Updated/)).toBeNull()
})

test('404 (no GitHub login) hides the whole section', async () => {
  vi.mocked(getGithubProfile).mockRejectedValue(new ApiError(404))
  const { container } = render(<GithubSection id="u2" />)
  await vi.waitFor(() => expect(container.querySelector('section')).toBeNull())
})

test('busy without saved data shows a small unavailable line', async () => {
  vi.mocked(getGithubProfile).mockRejectedValue(new ApiError(503))
  render(<GithubSection id="u2" />)
  expect(await screen.findByText('GitHub is busy.')).toBeInTheDocument()
  expect(screen.queryByRole('link')).toBeNull()
})
