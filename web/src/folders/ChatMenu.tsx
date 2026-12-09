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

const HOUR = 3_600_000
/** Mute choices: how long, in milliseconds; null is until turned back on. */
export const MUTE_FOR = [
  ['muteHour', HOUR],
  ['muteDay', 8 * HOUR],
  ['muteWeek', 168 * HOUR],
  ['muteForever', null],
] as const
export const isMuted = (c: Pick<ListItem, 'muted' | 'muted_until'>, now = Date.now()) => !!c.muted && (!c.muted_until || Date.parse(c.muted_until) > now)

/** One change at a time. `onFail` hears about a change that did not work. */
export function useRun(onChanged: () => void, onFail: () => void) {
  const busy = useRef(false)
  return async (op: () => Promise<void>, done?: () => void) => {
    if (busy.current) return
    busy.current = true
    try {
      await op()
      onChanged()
      done?.()
    } catch {
      onFail()
    } finally {
      busy.current = false
    }
  }
}
/** The changes a chat offers, shared by the row menu, the row's hover icons and the profile card. */
export const chatOps = (chat: ListItem) => ({
  mute: (ms: number | null) => () => muteChat(chat.id, ms === null ? undefined : new Date(Date.now() + ms).toISOString()),
  unmute: () => unmuteChat(chat.id),
  archive: () => setArchived(chat.id, !chat.archived_at),
})

/** Where a menu opens: at the Mute lengths, straight at the delete confirmation, or saying the last change failed. */
export type MenuStart = 'mute' | 'delete' | 'failed'

/** What a chat row's menu opens (right-click, Menu key, long press, the hover icons, the header ⋯): mute, archive, one switch per own folder, delete. Built from the Menu and a small dialog (not drawn). */
export function ChatMenu({ chat, name, own, start, onClose, onChanged }: { chat: ListItem; name: string; own: Folder[]; start?: MenuStart; onClose: () => void; onChanged: () => void }) {
  const [deleting, setDeleting] = useState(start === 'delete')
  const del = deleteKindOf(chat.type)
  if (deleting && del) return <DeleteChat id={chat.id} kind={del} onClose={onClose} onDone={onChanged} />
  return (
    <Modal variant="small" title={name} onClose={onClose}>
      <ChatActions chat={chat} name={name} own={own} start={start} onChanged={onChanged} onDone={onClose} onDelete={() => setDeleting(true)} />
    </Modal>
  )
}

/** The chat's actions as a menu, inside the row menu dialog or on the profile card. `onDone` after a change; `onDelete` replaces the built-in confirmation. */
export function ChatActions({ chat, name, own, start, onChanged, onDone, onDelete }: { chat: ListItem; name: string; own: Folder[]; start?: MenuStart; onChanged: () => void; onDone?: () => void; onDelete?: () => void }) {
  const [failed, setFailed] = useState(start === 'failed')
  const [choosing, setChoosing] = useState(start === 'mute') // the "how long" list of Mute
  const [deleting, setDeleting] = useState(false)
  const runOp = useRun(onChanged, () => setFailed(true))
  const run = (op: () => Promise<void>) => (setFailed(false), runOp(op, () => (setChoosing(false), onDone?.())))
  const ops = chatOps(chat)
  const archived = !!chat.archived_at
  const muted = isMuted(chat)
  const del = deleteKindOf(chat.type)
  return (
    <>
      {choosing ? (
        <Menu label={t('mute')}>
          {MUTE_FOR.map(([label, ms]) => (
            <MenuItem key={label} title={t(label)} onSelect={() => run(ops.mute(ms))} />
          ))}
        </Menu>
      ) : (
        <Menu label={t('chatOptions', { name })}>
          <MenuItem icon={<BellOffIcon />} title={muted ? t('unmute') : t('mute')} onSelect={() => (muted ? run(ops.unmute) : setChoosing(true))} />
          <MenuItem icon={<ArchiveIcon />} title={archived ? t('unarchive') : t('archive')} onSelect={() => run(ops.archive)} />
          {own.map((f) => {
            const inside = !!chat.folder_ids?.includes(f.id)
            return <MenuItem key={f.id} role="menuitemcheckbox" checked={inside} icon={inside ? <CheckIcon size={16} /> : undefined} title={<bdi>{f.name}</bdi>} onSelect={() => run(() => setInFolder(f.id, chat.id, !inside))} />
          })}
          {del && <DeleteChatItem kind={del} onSelect={() => (onDelete ? onDelete() : setDeleting(true))} />}
        </Menu>
      )}
      {failed && (
        <p role="alert" className="muted">
          {t(choosing ? 'muteFailed' : 'chatActionFailed')}
        </p>
      )}
      {deleting && del && <DeleteChat id={chat.id} kind={del} onClose={() => setDeleting(false)} onDone={onChanged} />}
    </>
  )
}

/** The open chat's header ⋯: the same menu as its row. An archived chat is not in the main list: no folder switches for it then. */
export function ChatHeaderMenu({ chat, name }: { chat: Conversation; name: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="avatar avatar-40 icon-btn chat-head-btn" aria-haspopup="menu" aria-label={t('chatOptions', { name })} onClick={() => setOpen(true)}>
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
