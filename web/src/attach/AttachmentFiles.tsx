import { useEffect, useState } from 'react'
import type { Attachment } from '../api/api'
import { t } from '../lang/i18n'
import { FileIcon, PhotoIcon } from '../shared/icons'
import { formatSize } from './files'
import { linkFor } from './upload'

/** Saves a file the browser cannot show inside the page (documents, audio): a short-lived link, opened in a new tab. */
export async function download(file: Attachment): Promise<boolean> {
  try {
    const a = document.createElement('a')
    a.href = await linkFor(file)
    a.download = file.file_name
    a.target = '_blank'
    a.rel = 'noopener'
    a.click()
    return true
  } catch {
    return false
  }
}

/** The image itself once its link arrives; a placeholder until then and when it fails. */
export function useLink(file: Attachment): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    linkFor(file).then((u) => live && setUrl(u), () => {})
    return () => void (live = false)
  }, [file])
  return url
}

function Thumb({ file, onView }: { file: Attachment; onView: (id: string) => void }) {
  const url = useLink(file)
  return (
    <button type="button" className="file-media" aria-label={t('openImage', { name: file.file_name })} onClick={() => onView(file.id)}>
      {url && file.kind === 'image' ? <img src={url} alt="" loading="lazy" /> : file.kind === 'video' && url ? <video src={url} preload="metadata" muted tabIndex={-1} /> : <PhotoIcon size={32} />}
    </button>
  )
}

/** The files of one message: images and videos open the viewer, everything else is a card that saves the file. */
export function Files({ files, onView }: { files: Attachment[]; onView: (id: string) => void }) {
  const [failed, setFailed] = useState(false)
  return (
    <div className="msg-files">
      {files.map((f) =>
        f.kind === 'image' || f.kind === 'video' ? (
          <Thumb key={f.id} file={f} onView={onView} />
        ) : (
          <button key={f.id} type="button" className="file-card" aria-label={t('attachmentNamed', { name: f.file_name, size: formatSize(f.size_bytes) })} onClick={async () => setFailed(!(await download(f)))}>
            <FileIcon size={22} />
            <span className="upload-info">
              <bdi className="upload-name">{f.file_name}</bdi>
              <span className="upload-meta">{formatSize(f.size_bytes)}</span>
            </span>
          </button>
        ),
      )}
      {failed && (
        <p role="alert" className="composer-warn">
          {t('fileOpenFailed')}
        </p>
      )}
    </div>
  )
}
