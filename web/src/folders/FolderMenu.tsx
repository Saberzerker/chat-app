import { useRef, useState } from 'react'
import { deleteFolder, renameFolder, type Folder } from '../api/api'
import { t } from '../lang/i18n'
import { Button } from '../shared/Button'
import { Menu, MenuItem } from '../shared/Menu'
import { Modal } from '../shared/Modal'

const NAME_MAX = 30 // the server refuses longer

/** Rename or delete one of the person's own folders. Opened from the ⋯ beside the selected folder chip (not drawn: built from Menu and Modal). */
export function FolderMenu({ folder, onClose, onChanged }: { folder: Folder; onClose: () => void; onChanged: (deleted: boolean) => void }) {
  const name = folder.name ?? ''
  const [step, setStep] = useState<'menu' | 'rename' | 'delete'>('menu')
  const [text, setText] = useState(name)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const pressing = useRef(false)
  const trimmed = text.trim()

  async function run(op: () => Promise<unknown>, deleted: boolean) {
    if (pressing.current) return
    pressing.current = true
    setBusy(true)
    setFailed(false)
    try {
      await op()
      onChanged(deleted)
      onClose()
    } catch {
      setFailed(true)
      setBusy(false)
    } finally {
      pressing.current = false
    }
  }
  const alert = failed && (
    <p role="alert" className="nf-error">
      {step === 'delete' ? t('folderDeleteFailed') : t('folderRenameFailed')}
    </p>
  )

  if (step === 'rename') {
    return (
      <Modal variant="small" title={t('renameFolder')} onClose={onClose}>
        <form
          className="nf-form"
          onSubmit={(e) => {
            e.preventDefault()
            if (trimmed && trimmed !== name) void run(() => renameFolder(folder.id, trimmed), false)
            else if (trimmed) onClose()
          }}
        >
          <label className="nf-name">
            <span className="nf-label">{t('folderName')}</span>
            <input data-autofocus className="input nf-input" maxLength={NAME_MAX} autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          {alert}
          <div className="nf-actions">
            <Button variant="secondary" size="md" onClick={onClose}>
              {t('cancel')}
            </Button>
            <Button variant="primary" size="md" type="submit" busy={busy} disabled={!trimmed}>
              {t('save')}
            </Button>
          </div>
        </form>
      </Modal>
    )
  }
  if (step === 'delete') {
    return (
      <Modal variant="small" title={t('deleteFolderTitle', { name })} onClose={onClose}>
        <p className="muted">{t('deleteFolderBody')}</p>
        {alert}
        <div className="nf-actions">
          <Button variant="secondary" size="md" data-autofocus onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button variant="primary" size="md" busy={busy} onClick={() => run(() => deleteFolder(folder.id), true)}>
            {t('deleteFolder')}
          </Button>
        </div>
      </Modal>
    )
  }
  return (
    <Modal variant="small" title={name} onClose={onClose}>
      <Menu label={t('folderOptions', { name })}>
        <MenuItem title={t('renameFolder')} onSelect={() => setStep('rename')} />
        <MenuItem title={t('deleteFolder')} onSelect={() => setStep('delete')} />
      </Menu>
    </Modal>
  )
}
