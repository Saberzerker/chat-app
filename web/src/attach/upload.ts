import { ApiError, getAttachmentUrl, requestUpload, sendFiles, type Attachment, type Message } from '../api/api'
import { LINK_MS } from './files'

/** PUT the bytes once, with the exact type the server recorded. XHR rather than fetch: only it reports progress. */
function put(url: string, file: File, onProgress: (loaded: number) => void, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest()
    x.open('PUT', url)
    x.setRequestHeader('Content-Type', file.type)
    x.upload.onprogress = (e) => onProgress(e.loaded)
    x.onload = () => (x.status >= 200 && x.status < 300 ? resolve() : reject(new ApiError(x.status)))
    x.onerror = x.ontimeout = () => reject(new ApiError(0))
    x.onabort = () => reject(new DOMException('cancelled', 'AbortError'))
    signal.addEventListener('abort', () => x.abort(), { once: true })
    if (signal.aborted) return void x.abort()
    x.send(file)
  })
}

/** Record, upload, then send the message. Throws ApiError, or AbortError when cancelled (the unsent file stays unattached; the server sweeps it). */
export async function uploadAndSend(chatId: string, file: File, onProgress: (loaded: number) => void, signal: AbortSignal, clientId: string = crypto.randomUUID()): Promise<Message> {
  const { attachment, upload_url } = await requestUpload(chatId, file, signal)
  await put(upload_url, file, onProgress, signal)
  return sendFiles(chatId, clientId, [attachment.id])
}

const links = new Map<string, { url: string; until: number }>()
/** A viewing link, reused for a few minutes (they expire after 5). */
export async function linkFor(file: Pick<Attachment, 'id'>): Promise<string> {
  const hit = links.get(file.id)
  if (hit && hit.until > Date.now()) return hit.url
  const { url } = await getAttachmentUrl(file.id)
  links.set(file.id, { url, until: Date.now() + LINK_MS })
  return url
}
