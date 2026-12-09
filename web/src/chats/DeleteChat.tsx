import { useId, useRef, useState } from 'react'
import { ApiError, hideChat } from '../api/api'
import { useApp } from '../app/context'
import { t } from '../lang/i18n'
import { deleteRoom } from '../rooms/api'
import { Button } from '../shared/Button'
import { TrashIcon } from '../shared/icons'
import { LoadAlert } from '../shared/LoadAlert'
import { MenuItem } from '../shared/Menu'
import { Modal } from '../shared/Modal'

// Deleting a chat, in one place so the menus that offer it can move (P-11 turns the row ⋯ into hover icons).
// Not drawn: built from the message delete dialog (screen 309) and the existing Modal, Menu and danger button.

/** direct: hidden for me. group / room-leave: leave, then hidden for me. room-delete: an admin deletes the room for everyone. */
export type DeleteKind = 'direct' | 'group' | 'room-leave' | 'room-delete'

const TEXT = {
  direct: { action: 'deleteChat', title: 'deleteChatTitle', body: 'deleteChatBody' },
  group: { action: 'exitAndDelete', title: 'exitDeleteTitle', body: 'exitDeleteBody' },
  'room-leave': { action: 'leaveRoom', title: 'leaveRoomTitle', body: 'leaveRoomBody' },
  'room-delete': { action: 'deleteRoom', title: 'deleteRoomTitle', body: 'deleteRoomBody' },
} as const

/** What a chat menu offers for this chat type; repo rooms are left or deleted from the room details instead. */
export const deleteKindOf = (type: string): DeleteKind | null => (type === 'direct' ? 'direct' : type === 'group' ? 'group' : null)

/** The action's name: Delete chat, Exit and delete, Leave room, Delete room. */
export const deleteLabel = (kind: DeleteKind) => t(TEXT[kind].action)

/** The menu item (danger) that opens the confirmation. */
export function DeleteChatItem({ kind, onSelect }: { kind: DeleteKind; onSelect: () => void }) {
  return <MenuItem icon={<TrashIcon />} title={<span className="menu-danger">{deleteLabel(kind)}</span>} onSelect={onSelect} />
}

/** Asks first. A room delete waits until the repo's owner/name is typed exactly. Done: the chat leaves the list and its page. */
export function DeleteChat({ id, kind, repo = '', onClose, onDone }: { id: string; kind: DeleteKind; repo?: string; onClose: () => void; onDone?: () => void }) {
  const { dropChat } = useApp()
  const [typed, setTyped] = useState('')
  const [failed, setFailed] = useState(false)
  const pressing = useRef(false)
  const field = useId()
  const text = TEXT[kind]
  const room = kind === 'room-delete'
  const ready = !room || typed === repo // case-sensitive, as the server checks it
  async function go() {
    if (pressing.current || !ready) return
    pressing.current = true
    setFailed(false)
    try {
      await (room ? deleteRoom(id, repo) : hideChat(id))
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 404)) return setFailed(true) // 404: already gone for me
    } finally {
      pressing.current = false
    }
    onClose()
    dropChat(id)
    onDone?.()
  }
  return (
    <Modal variant="small" title={t(text.title)} onClose={onClose}>
      <p className="soon-text">{t(text.body)}</p>
      {room && (
        <label className="nf-name" htmlFor={field}>
          <span className="nf-label">{t('deleteRoomType', { name: repo })}</span>
          <input data-autofocus id={field} className="input nf-input mono" dir="ltr" autoComplete="off" autoCapitalize="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void go()} />
        </label>
      )}
      {failed && <LoadAlert text={t('chatActionFailed')} />}
      <div className="gi-confirm">
        <Button variant="secondary" size="md" data-autofocus={room ? undefined : true} onClick={onClose}>
          {t('cancel')}
        </Button>
        <Button variant="primary" size="md" className="btn-danger" disabled={!ready} onClick={() => void go()}>
          {t(text.action)}
        </Button>
      </div>
    </Modal>
  )
}
