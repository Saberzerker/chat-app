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

// ---- the repo viewer (GET /repos/...) and a room's activity ----
export type Readme = { name: string; format: string; text: string; truncated: boolean }
export type Release = { tag: string; name: string | null; published_at: string | null; prerelease: boolean; html_url: string | null }
export type Overview = { repo: RepoMeta; readme: Readme | null; branches: string[]; branches_truncated: boolean; releases: Release[] }
export type FileEntry = { path: string; type: 'file' | 'dir' | 'symlink' | 'submodule'; size: number | null }
export type FileList = { branch: string; entries: FileEntry[]; truncated: boolean }
/** kind: text | binary | too_large | directory | symlink | submodule. Only `text` has content. */
export type FileView = { path: string; branch: string; kind: string; size: number; content: string | null; truncated: boolean; target: string | null; submodule_url: string | null; html_url: string | null }
export type Label = { name: string; color: string }
export type Pull = { number: number; title: string; state: string; draft: boolean; merged: boolean; author: string | null; avatar_url: string | null; head_branch: string; base_branch: string; labels: Label[]; created_at: string; updated_at: string; html_url: string }
export type Issue = { number: number; title: string; state: string; author: string | null; avatar_url: string | null; labels: Label[]; comments: number; created_at: string; updated_at: string; html_url: string | null }
export type Page<T> = { items: T[]; page: number; has_more: boolean }
export type ActivityItem = { id: number; kind: string; action: string; title: string; url: string | null; actor: string | null; happened_at: string }
export type Activity = { items: ActivityItem[]; next_before: string | null; unavailable: boolean; checked_at: string | null }

const repoUrl = (r: { owner: string; name: string }) => `/api/v1/repos/${enc(r.owner)}/${enc(r.name)}`
export type RoomRepo = { owner: string; name: string }
type R = RoomRepo
export const getOverview = (r: R, signal?: AbortSignal) => call<GitHubResult<Overview>>(repoUrl(r), { signal })
export const getFiles = (r: R, signal?: AbortSignal) => call<GitHubResult<FileList>>(`${repoUrl(r)}/files`, { signal })
export const getFile = (r: R, branch: string, path: string, signal?: AbortSignal) =>
  call<GitHubResult<FileView>>(`${repoUrl(r)}/file?branch=${enc(branch)}&path=${enc(path)}`, { signal })
export const getPulls = (r: R, state: 'open' | 'closed', page: number, signal?: AbortSignal) => call<GitHubResult<Page<Pull>>>(`${repoUrl(r)}/pulls?state=${state}&page=${page}`, { signal })
export const getIssues = (r: R, state: 'open' | 'closed', page: number, signal?: AbortSignal) => call<GitHubResult<Page<Issue>>>(`${repoUrl(r)}/issues?state=${state}&page=${page}`, { signal })
/** Members only. `before` is the previous page's next_before. */
export const getActivity = (chatId: string, before: string | null, signal?: AbortSignal) =>
  call<Activity>(`/api/v1/conversations/${enc(chatId)}/activity${before ? `?before=${enc(before)}` : ''}`, { signal })
/** "Check GitHub now": at most once a minute per room (the answer says so). */
export const refreshRoom = (chatId: string) => call<{ refreshed: boolean; new_events: number; retry_after_seconds: number | null; unavailable: boolean; checked_at: string | null }>(`/api/v1/conversations/${enc(chatId)}/refresh`, { method: 'POST' })
