import { useRef, useState } from 'react'
import { muteChat, setArchived, setInFolder, unmuteChat, type Conversation, type Folder, type ListItem } from '../api/api'
import { useApp } from '../app/context'
import { getRoute, inArchive } from '../app/route'
import { MoreIcon } from '../shared/icons'
import { useFolders } from './useFolders'
import { t } from '../lang/i18n'
import { Menu, MenuItem } from '../shared/Menu'
import { Modal } from '../shared/Modal'
import { DeleteChat, DeleteChatItem, deleteKindOf } from '../chats/DeleteChat'
import { ArchiveIcon, BellOffIcon, CheckIcon } from './icons'

/** What a chat row's ⋯ button (and the chat header's) opens: mute, archive, one switch per own folder, delete. Built from the Menu and a small dialog (not drawn). */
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
  const [deleting, setDeleting] = useState(false)
  const del = deleteKindOf(chat.type)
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
  if (deleting && del) return <DeleteChat id={chat.id} kind={del} onClose={onClose} onDone={onChanged} />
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
        {del && <DeleteChatItem kind={del} onSelect={() => setDeleting(true)} />}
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

/** The open chat's header ⋯: the same menu as its row. An archived chat is not in the main list: no folder switches for it then. */
export function ChatHeaderMenu({ chat, name }: { chat: Conversation; name: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="avatar avatar-40 btn-secondary icon-btn chat-head-btn" aria-haspopup="menu" aria-label={t('chatOptions', { name })} onClick={() => setOpen(true)}>
        <MoreIcon size={19} />
      </button>
      {open && <HeaderMenu chat={chat} name={name} onClose={() => setOpen(false)} />}
    </>
  )
}

function HeaderMenu({ chat, name, onClose }: { chat: Conversation; name: string; onClose: () => void }) {
  const { chats, reloadChats } = useApp()
  const folders = useFolders(null) // only while the menu is open
  const row = chats.find((c) => c.id === chat.id)
  const item: ListItem = row ?? { id: chat.id, type: chat.type, name: chat.name, created_at: '', other_user: null, last_message: null, unread_count: 0, archived_at: inArchive(getRoute().path) ? 'archived' : null, muted: chat.muted, muted_until: chat.muted_until }
  return <ChatMenu chat={item} name={name} own={row ? folders.own : []} onClose={onClose} onChanged={() => (reloadChats(), folders.load())} />
}
