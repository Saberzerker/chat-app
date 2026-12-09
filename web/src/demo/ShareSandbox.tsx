import { useEffect, useRef, useState } from 'react'
import { t } from '../lang/i18n'
import { authFetch } from '../session/session'
import { Button } from '../shared/Button'
import { AlertIcon } from '../shared/icons'
import { Modal } from '../shared/Modal'

/** "Share this sandbox": makes a link on request (a new one replaces the old) and offers it to copy. The link lives in this component only. */
export function ShareSandbox({ onClose }: { onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [copied, setCopied] = useState<boolean | null>(null)
  const field = useRef<HTMLInputElement>(null)
  const copyButton = useRef<HTMLButtonElement>(null)
  useEffect(() => void (url && copyButton.current?.focus()), [url]) // the Create button is gone: keep focus inside the dialog so Esc works

  async function create() {
    if (busy) return
    setBusy(true)
    setFailed(false)
    setCopied(null)
    try {
      const r = await authFetch('/api/v1/demo/share', { method: 'POST' })
      const j = r.ok ? await r.json() : null
      if (typeof j?.url !== 'string') throw new Error()
      setUrl(j.url)
    } catch {
      setFailed(true)
    }
    setBusy(false)
  }

  async function copy() {
    field.current?.select()
    try {
      await navigator.clipboard.writeText(url!)
      setCopied(true)
    } catch {
      setCopied(false) // the text stays selected for Ctrl+C
    }
  }

  return (
    <Modal title={t('shareTitle')} variant="small" onClose={onClose}>
      <p className="soon-text">{t('shareIntro')}</p>
      <p className="soon-text">{t('sharePrivate')}</p>
      {failed && (
        <div role="alert" className="alert">
          <AlertIcon />
          <div className="alert-body">{t('shareFailed')}</div>
        </div>
      )}
      {url ? (
        <>
          <input ref={field} readOnly aria-label={t('shareLinkLabel')} value={url} className="share-link mono" dir="ltr" onFocus={(e) => e.currentTarget.select()} />
          <Button ref={copyButton} variant="primary" onClick={() => void copy()}>
            {t('shareCopy')}
          </Button>
          <div role="status" className="note">
            {copied === true ? t('shareCopied') : copied === false ? t('shareCopyFailed') : ''}
          </div>
          <p className="note">{t('shareReplaces')}</p>
          <Button variant="secondary" aria-disabled={busy || undefined} onClick={() => void create()}>
            {busy ? t('shareCreating') : t('shareAgain')}
          </Button>
        </>
      ) : (
        <Button variant="primary" aria-disabled={busy || undefined} data-autofocus onClick={() => void create()}>
          {busy ? t('shareCreating') : t('shareCreate')}
        </Button>
      )}
    </Modal>
  )
}
