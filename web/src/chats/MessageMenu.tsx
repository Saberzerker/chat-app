import { useLayoutEffect, useRef } from 'react'
import { t } from '../lang/i18n'
import { Menu, MenuItem, Popover } from '../shared/Menu'
import { Modal } from '../shared/Modal'
import { CopyIcon, EditIcon, TrashIcon } from '../shared/icons'
import { useWide } from '../shared/useMedia'
import { minutesLeft } from './messages'
import { placeMenu } from './placeMenu'

/** The message a menu is opened for, and where (window coordinates; a sheet on a phone ignores them). */
export type MenuTarget = { id: string; content: string; created: number; mine: boolean; x: number; y: number }

/**
 * Screens 306 and 307, with only Copy, Edit and Delete so far: a popover at the pointer on a wide screen, a bottom sheet on a phone.
 * Edit shows for your own message while its hour lasts; Delete for your own, or any message when you are a group's admin.
 */
export function MessageMenu({ target, canDelete, onEdit, onDelete, onClose }: { target: MenuTarget; canDelete: boolean; onEdit: (t: MenuTarget) => void; onDelete: (t: MenuTarget) => void; onClose: () => void }) {
  const wide = useWide()
  const spot = useRef<HTMLDivElement>(null)
  const left = target.mine ? minutesLeft(target.created, Date.now()) : 0
  const done = (fn?: (t: MenuTarget) => void) => () => {
    onClose()
    fn?.(target)
  }
  const copy = done(() => void navigator.clipboard?.writeText(target.content).catch(() => {}))
  const edit = done(onEdit)
  const del = done(onDelete)

  // Set through the element's style object, which the strict CSP allows (an attribute it does not). Physical left/top: they are window coordinates.
  useLayoutEffect(() => {
    const el = spot.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    const p = placeMenu(target, { w: width, h: height }, { w: innerWidth, h: innerHeight })
    el.style.setProperty('--x', `${p.x}px`)
    el.style.setProperty('--y', `${p.y}px`)
  }, [target])

  const items = (
    <Menu label={t('messageActions')} shortcuts={{ c: copy, ...(left > 0 && { e: edit }), ...(canDelete && { delete: del }) }}>
      <MenuItem icon={<CopyIcon />} title={t('copy')} shortcut="C" onSelect={copy} />
      {left > 0 && <MenuItem icon={<EditIcon />} title={t('edit')} help={t('minLeft', { n: left })} shortcut="E" onSelect={edit} />}
      {canDelete && <MenuItem icon={<TrashIcon />} title={<span className="menu-danger">{t('delete')}</span>} shortcut="Del" onSelect={del} />}
    </Menu>
  )
  return wide ? (
    <div ref={spot} className="msg-menu">
      <Popover onClose={onClose}>{items}</Popover>
    </div>
  ) : (
    <Modal variant="sheet" title={t('messageActions')} onClose={onClose}>
      {items}
    </Modal>
  )
}
