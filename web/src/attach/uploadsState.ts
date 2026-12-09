import type { Refusal } from './files'

export type Upload = { id: string; name: string; size: number; loaded: number; at: number; failed?: boolean }
/** A file that was not sent, and why. It stays until dismissed. */
export type Notice = { name: string; size: number; why: Refusal | 'failed' | 'busy' }
export type UploadsState = { items: Upload[]; notice: Notice | null }
export const noUploads: UploadsState = { items: [], notice: null }

export type UploadsAction =
  | { t: 'add'; upload: Upload }
  | { t: 'progress'; id: string; loaded: number }
  | { t: 'remove'; id: string }
  | { t: 'fail'; id: string }
  | { t: 'retry'; id: string }
  | { t: 'notice'; notice: Notice | null }

export function uploadsReducer(s: UploadsState, a: UploadsAction): UploadsState {
  switch (a.t) {
    case 'add': return { items: [...s.items, a.upload], notice: null }
    case 'progress': return { ...s, items: s.items.map((u) => (u.id === a.id ? { ...u, loaded: Math.max(u.loaded, a.loaded) } : u)) }
    case 'fail': return { ...s, items: s.items.map((u) => (u.id === a.id ? { ...u, failed: true } : u)) }
    case 'retry': return { ...s, items: s.items.map((u) => (u.id === a.id ? { ...u, failed: false, loaded: 0 } : u)) }
    case 'remove': return { ...s, items: s.items.filter((u) => u.id !== a.id) }
    case 'notice': return { ...s, notice: a.notice }
  }
}
