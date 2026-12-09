import { useRef, useState } from 'react'
import { muteChat, setArchived, setInFolder, unmuteChat, type Folder, type ListItem } from '../api/api'
import { t } from '../lang/i18n'
import { Menu, MenuItem } from '../shared/Menu'
import { Modal } from '../shared/Modal'
import { ArchiveIcon, BellOffIcon, CheckIcon } from './icons'

/** What a chat row's ⋯ button opens: archive or unarchive, and one switch per own folder. Built from the Menu and a small dialog (not drawn). */
const HOUR = 3_600_000
/** Mute choices: how long, in milliseconds; null is until turned back on. */
export const MUTE_FOR = [
  ['muteHour', HOUR],
  ['muteDay', 8 * HOUR],
  ['muteWeek', 168 * HOUR],
  ['muteForever', null],
] as const
export const isMuted = (c: Pick<ListItem, 'muted' | 'muted_until'>, now = Date.now()) => !!c.muted && (!c.muted_until || Date.parse(c.muted_until) > now)

export function ChatMenu({ chat, name, own, onClose, onChanged }: { chat: ListItem; name: string; own: Folder[]; onClose: () => void; onChanged: () => void }) {
  const [failed, setFailed] = useState(false)
  const busy = useRef(false)
  const archived = !!chat.archived_at
  const [choosing, setChoosing] = useState(false) // the "how long" list of Mute
  const muted = isMuted(chat)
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
      {choosing ? (
        <Menu label={t('mute')}>
          {MUTE_FOR.map(([label, ms]) => (
            <MenuItem key={label} title={t(label)} onSelect={() => run(() => muteChat(chat.id, ms === null ? undefined : new Date(Date.now() + ms).toISOString()))} />
          ))}
        </Menu>
      ) : (
      <Menu label={t('chatOptions', { name })}>
        <MenuItem icon={<BellOffIcon />} title={muted ? t('unmute') : t('mute')} onSelect={() => (muted ? run(() => unmuteChat(chat.id)) : setChoosing(true))} />
        <MenuItem icon={<ArchiveIcon />} title={archived ? t('unarchive') : t('archive')} onSelect={() => run(() => setArchived(chat.id, !archived))} />
        {own.map((f) => {
          const inside = !!chat.folder_ids?.includes(f.id)
          return <MenuItem key={f.id} role="menuitemcheckbox" checked={inside} icon={inside ? <CheckIcon size={16} /> : undefined} title={<bdi>{f.name}</bdi>} onSelect={() => run(() => setInFolder(f.id, chat.id, !inside))} />
        })}
      </Menu>
      )}
      {failed && (
        <p role="alert" className="muted">
          {t(choosing ? 'muteFailed' : 'chatActionFailed')}
        </p>
      )}
    </Modal>
  )
}
