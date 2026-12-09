import type { LabelKey } from '../lang/i18n'

export const TABS = ['overview', 'files', 'pulls', 'issues', 'activity'] as const
export type RepoTab = (typeof TABS)[number]
export const TAB_LABEL: Record<RepoTab, LabelKey> = { overview: 'roomOverview', files: 'roomFiles', pulls: 'roomPulls', issues: 'roomIssues', activity: 'roomActivity' }

const KEY = 'chat.roomTab'
/** The last tab used on this device (storage may be blocked or hold junk). */
export function lastTab(): RepoTab {
  try {
    const v = localStorage.getItem(KEY)
    return (TABS as readonly string[]).includes(v ?? '') ? (v as RepoTab) : 'overview'
  } catch {
    return 'overview'
  }
}
export function saveTab(tab: RepoTab) {
  try {
    localStorage.setItem(KEY, tab)
  } catch {
    // not saved: the next visit opens Overview
  }
}
/** Only links to GitHub become links: the server checks this too. */
export const gh = (url: string | null | undefined) => (url && url.startsWith('https://github.com/') ? url : null)
