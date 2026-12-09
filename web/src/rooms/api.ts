import { call, json, type Conversation } from '../api/api'

/** What every repo viewer call wraps its data in. `stale` means GitHub could not be asked: `data` is a saved copy `age_seconds` old. */
export type GitHubResult<T> = { data: T; fetched_at: string; age_seconds: number; stale: boolean }
export type RepoMeta = {
  full_name: string
  description: string | null
  html_url: string
  default_branch: string
  stars: number
  forks: number
  language: string | null
  license: string | null
  topics: string[]
  archived: boolean
  pushed_at: string | null
}
export type LinkPreview = { kind: string; number: number | null; repo: RepoMeta }

const enc = encodeURIComponent
export const previewRepo = (url: string, signal?: AbortSignal) => call<GitHubResult<LinkPreview>>(`/api/v1/github/preview?url=${enc(url)}`, { signal })
/** A new room for a public repo; you are its admin. 400/404 = not a public repo, 429 = too many rooms, 503 = GitHub is busy. */
export const createRepoRoom = (repoUrl: string) => call<Conversation>('/api/v1/conversations', json({ type: 'repo', repo_url: repoUrl }))
