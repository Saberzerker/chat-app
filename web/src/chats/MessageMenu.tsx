import { useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { t } from '../lang/i18n'
import { Menu, MenuItem, Popover } from '../shared/Menu'
import { Modal } from '../shared/Modal'
import { CopyIcon, EditIcon, GlobeIcon, TrashIcon } from '../shared/icons'
import { useMedia, useWide } from '../shared/useMedia'
import { minutesLeft } from './messages'
import { placeMenu } from './placeMenu'

/** The message a menu is opened for, and where (window coordinates; a sheet on a phone ignores them). */
export type MenuTarget = { id: string; content: string; created: number; mine: boolean; /** false for a message with files: only text can be edited */ text?: boolean; x: number; y: number }

/**
 * Phone: a copy of the pressed message sits above the scrim, where the original is (nudged up if the sheet would cover it).
 * It is a decoration: hidden from screen readers and the keyboard. The copy is made with cloneNode, never from markup text.
 */
function Lifted({ id }: { id: string }) {
  const box = useRef<HTMLDivElement>(null)
  const still = useMedia('(prefers-reduced-motion: reduce)')
  useLayoutEffect(() => {
    const el = box.current
    const row = [...document.querySelectorAll<HTMLElement>('li[data-id]')].find((r) => r.dataset.id === id)
    if (!el || !row) return
    const r = row.getBoundingClientRect()
    const copy = row.cloneNode(true) as HTMLElement
    copy.querySelectorAll('.msg-tools').forEach((n) => n.remove())
    copy.removeAttribute('tabindex')
    copy.removeAttribute('data-id')
    el.replaceChildren(copy)
    const sheetTop = document.querySelector('.modal-sheet')?.getBoundingClientRect().top ?? innerHeight
    el.style.setProperty('--x', `${r.left}px`)
    el.style.setProperty('--y', `${Math.min(r.top, Math.max(0, sheetTop - r.height - 8))}px`)
    el.style.setProperty('--w', `${r.width}px`)
  }, [id])
  return createPortal(<div ref={box} className={`msg-lift${still ? ' is-still' : ''}`} aria-hidden="true" inert />, document.body)
}

/**
 * Screens 306 and 307, with only Copy, Edit and Delete so far: a popover at the pointer on a wide screen; on a phone the message is lifted above the scrim with a bottom sheet under it.
 * Edit shows for your own message while its hour lasts; Delete for your own, or any message when you are a group's admin.
 */
export function MessageMenu({ target, canDelete, onTranslate, onEdit, onDelete, onClose }: { target: MenuTarget; canDelete: boolean; /** Shown on someone else's text message (screen 307). */ onTranslate?: (id: string) => void; onEdit: (t: MenuTarget) => void; onDelete: (t: MenuTarget) => void; onClose: () => void }) {
  const wide = useWide()
  const spot = useRef<HTMLDivElement>(null)
  const left = target.mine && target.text !== false ? minutesLeft(target.created, Date.now()) : 0
  const done = (fn?: (t: MenuTarget) => void) => () => {
    onClose()
    fn?.(target)
  }
  const copy = done(() => void navigator.clipboard?.writeText(target.content).catch(() => {}))
  const edit = done(onEdit)
  const del = done(onDelete)
  const translate = onTranslate && !target.mine && target.text && target.content.trim() ? done(() => onTranslate(target.id)) : null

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
      {translate && <MenuItem icon={<GlobeIcon />} title={t('translate')} onSelect={translate} />}
      {left > 0 && <MenuItem icon={<EditIcon />} title={t('edit')} help={t('minLeft', { n: left })} shortcut="E" onSelect={edit} />}
      {canDelete && <MenuItem icon={<TrashIcon />} title={<span className="menu-danger">{t('delete')}</span>} shortcut="Del" onSelect={del} />}
    </Menu>
  )
  return wide ? (
    <div ref={spot} className="msg-menu">
      <Popover onClose={onClose}>{items}</Popover>
    </div>
  ) : (
    <>
      <Modal variant="sheet" title={t('messageActions')} onClose={onClose}>
        {items}
      </Modal>
      <Lifted id={target.id} />
    </>
  )
}
