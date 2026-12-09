import type { Attachment, Message } from '../api/api'

/** The server's limit (50 MiB) and its list of types; checked here too so a refused file never starts uploading. */
export const MAX_BYTES = 50 * 1024 * 1024
export const TYPES = [
  'image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'audio/mpeg', 'audio/wav', 'audio/mp4', 'audio/x-m4a',
  'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'text/plain',
]
export const PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp,video/mp4,video/webm'
export const FILE_ACCEPT = TYPES.join(',')

export type Refusal = 'tooLarge' | 'type' | 'empty'
export const refusal = (f: { type: string; size: number }): Refusal | null => (f.size > MAX_BYTES ? 'tooLarge' : f.size === 0 ? 'empty' : TYPES.includes(f.type) ? null : 'type')

/** "3.4 MB": one decimal above 1 MB, whole numbers below it. Digits stay 0-9 in every language. */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  const mb = bytes / (1024 * 1024)
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`
}
export const percent = (loaded: number, total: number) => (total <= 0 ? 0 : Math.min(100, Math.floor((loaded / total) * 100)))

/** Everything the viewer can browse: the images and videos of the loaded messages, oldest first. */
export type Viewable = { file: Attachment; sender: string; at: string; messageId: string }
export const viewables = (messages: Message[]): Viewable[] =>
  messages.flatMap((m) => (m.kind === 'media' ? (m.attachments ?? []).filter((a) => a.kind === 'image' || a.kind === 'video').map((file) => ({ file, sender: m.sender_id, at: m.created_at, messageId: m.id })) : []))

/** Previous and next stop at the ends. */
export const stepIndex = (i: number, dir: -1 | 1, n: number) => Math.max(0, Math.min(n - 1, i + dir))

/** A saved link lasts 5 minutes; reuse it for 4. */
export const LINK_MS = 4 * 60 * 1000
