import { useEffect, useState } from 'react'
import { rich, t } from '../lang/i18n'
import { clock, dayLabel } from '../chats/format'
import { nameOf } from '../chats/people'
import { Modal } from '../shared/Modal'
import { DownloadIcon, BackIcon, NextIcon } from '../shared/icons'
import { stepIndex, type Viewable } from './files'
import { linkFor } from './upload'

/**
 * The full-size viewer (screen 409), opened on one image or video of the chat. Arrow keys browse, Esc closes.
 * Forward hands the message to the chat's picker. Left out: the strip shows numbers, not thumbnails (no thumbnails are made yet).
 */
export function MediaViewer({ items, startId, onClose, onForward }: { items: Viewable[]; startId: string; onClose: () => void; onForward: (messageId: string) => void }) {
  const [i, setI] = useState(() => Math.max(0, items.findIndex((v) => v.file.id === startId)))
  const [url, setUrl] = useState<{ id: string; href: string | null } | null>(null)
  const cur = items[Math.min(i, items.length - 1)]
  const id = cur?.file.id
  useEffect(() => {
    if (!cur) return
    let live = true
    linkFor(cur.file).then((href) => live && setUrl({ id: cur.file.id, href }), () => live && setUrl({ id: cur.file.id, href: null }))
    return () => void (live = false)
  }, [cur])
  useEffect(() => void (!cur && onClose()), [cur, onClose]) // the file was deleted while open
  if (!cur) return null
  const step = (d: -1 | 1) => setI(stepIndex(i, d, items.length))
  const href = url?.id === id ? url.href : undefined // undefined: still loading, null: failed
  const at = new Date(cur.at)
  return (
    <Modal title={t('viewerLabel')} variant="dialog" onClose={onClose}>
      <div
        className="viewer"
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') step(document.dir === 'rtl' ? 1 : -1)
          else if (e.key === 'ArrowRight') step(document.dir === 'rtl' ? -1 : 1)
        }}
      >
        <div className="viewer-head">
          <div className="upload-info">
            <bdi className="upload-name">{nameOf(cur.sender)}</bdi>
            <span className="upload-meta">
              {dayLabel(at)} {clock(at)} · {t('viewerPosition', { i: String(i + 1), n: String(items.length) })}
            </span>
          </div>
          <button type="button" className="btn-secondary viewer-forward" onClick={() => onForward(cur.messageId)}>
            {t('forward')}
          </button>
          {href && (
            <a className="avatar avatar-40 btn-secondary icon-btn" href={href} download={cur.file.file_name} target="_blank" rel="noopener" aria-label={t('viewerDownload')}>
              <DownloadIcon size={18} />
            </a>
          )}
        </div>
        <div className="viewer-stage">
          <button type="button" className="avatar avatar-40 btn-secondary icon-btn" aria-label={t('viewerPrev')} aria-disabled={i === 0} onClick={() => step(-1)}>
            <BackIcon size={18} />
          </button>
          <div className="viewer-media" aria-busy={href === undefined}>
            {href === null && <p role="alert">{t('viewerFailed')}</p>}
            {href && (cur.file.kind === 'image' ? <img key={cur.file.id} src={href} alt={cur.file.file_name} /> : <video key={cur.file.id} src={href} controls autoPlay={false} aria-label={cur.file.file_name} />)}
          </div>
          <button type="button" className="avatar avatar-40 btn-secondary icon-btn" aria-label={t('viewerNext')} aria-disabled={i === items.length - 1} onClick={() => step(1)}>
            <NextIcon size={18} />
          </button>
        </div>
        <div className="viewer-dots">
          {items.map((v, n) => (
            <button key={v.file.id} type="button" className="viewer-dot" aria-label={t('viewerItem', { i: String(n + 1) })} aria-current={n === i || undefined} onClick={() => setI(n)} />
          ))}
        </div>
        <p className="viewer-hint">{rich('viewerHint', { left: <kbd>←</kbd>, right: <kbd>→</kbd>, esc: <kbd>{t('escKey')}</kbd> })}</p>
      </div>
    </Modal>
  )
}
