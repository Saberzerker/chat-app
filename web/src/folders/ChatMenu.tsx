import { useRef, useState } from 'react'
import { setArchived, setInFolder, type Folder, type ListItem } from '../api/api'
import { t } from '../lang/i18n'
import { Menu, MenuItem } from '../shared/Menu'
import { Modal } from '../shared/Modal'
import { ArchiveIcon, CheckIcon } from './icons'

/** What a chat row's ⋯ button opens: archive or unarchive, and one switch per own folder. Built from the Menu and a small dialog (not drawn). */
export function ChatMenu({ chat, name, own, onClose, onChanged }: { chat: ListItem; name: string; own: Folder[]; onClose: () => void; onChanged: () => void }) {
  const [failed, setFailed] = useState(false)
  const busy = useRef(false)
  const archived = !!chat.archived_at
  async function run(op: () => Promise<void>) {
    if (busy.current) return
    busy.current = true
    setFailed(false)
    try {
      await op()
      onChanged()
      onClose()
    } catch {
      setFailed(true)
    } finally {
      busy.current = false
    }
  }
  return (
    <Modal variant="small" title={name} onClose={onClose}>
      <Menu label={t('chatOptions', { name })}>
        <MenuItem icon={<ArchiveIcon />} title={archived ? t('unarchive') : t('archive')} onSelect={() => run(() => setArchived(chat.id, !archived))} />
        {own.map((f) => {
          const inside = !!chat.folder_ids?.includes(f.id)
          return <MenuItem key={f.id} role="menuitemcheckbox" checked={inside} icon={inside ? <CheckIcon size={16} /> : undefined} title={<bdi>{f.name}</bdi>} onSelect={() => run(() => setInFolder(f.id, chat.id, !inside))} />
        })}
      </Menu>
      {failed && (
        <p role="alert" className="muted">
          {t('chatActionFailed')}
        </p>
      )}
    </Modal>
  )
}
