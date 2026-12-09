import { useRef, useState } from 'react'
import { t } from '../lang/i18n'
import { FileIcon, PhotoIcon, PlusIcon, SnippetIcon } from '../shared/icons'
import { Menu, MenuItem, Popover } from '../shared/Menu'
import { FILE_ACCEPT, PHOTO_ACCEPT } from './files'

/** The plus button (screen 406): Photo or video and File open the system picker, Code snippet adds a code block to the text. */
export function AttachMenu({ onFiles, onSnippet, disabled, chooseRef }: { onFiles: (files: File[]) => void; onSnippet: () => void; disabled: boolean; chooseRef: React.RefObject<(() => void) | null> }) {
  const [open, setOpen] = useState(false)
  const photo = useRef<HTMLInputElement>(null)
  const other = useRef<HTMLInputElement>(null)
  chooseRef.current = () => other.current?.click() // the "Choose another file" button of a refusal
  const pick = (el: HTMLInputElement | null) => (setOpen(false), el?.click())
  const read = (e: React.ChangeEvent<HTMLInputElement>) => {
    onFiles([...(e.target.files ?? [])])
    e.target.value = '' // the same file can be chosen again
  }
  return (
    <div className="attach-wrap">
      <button type="button" data-popover-trigger aria-haspopup="menu" aria-expanded={open} aria-label={t('attachLabel')} className="attach-btn" disabled={disabled} onClick={() => setOpen(!open)}>
        <PlusIcon size={18} />
      </button>
      {/* Hidden pickers: tabIndex -1, the menu items are the way in for the keyboard. */}
      <input ref={photo} type="file" hidden tabIndex={-1} multiple accept={PHOTO_ACCEPT} onChange={read} />
      <input ref={other} type="file" hidden tabIndex={-1} multiple accept={FILE_ACCEPT} onChange={read} />
      {open && (
        <Popover className="attach-menu" onClose={() => setOpen(false)}>
          <Menu label={t('attachLabel')}>
            <MenuItem icon={<PhotoIcon size={16} />} title={t('attachPhoto')} onSelect={() => pick(photo.current)} />
            <MenuItem icon={<FileIcon size={16} />} title={t('attachFile')} onSelect={() => pick(other.current)} />
            <MenuItem icon={<SnippetIcon size={16} />} title={t('attachSnippet')} onSelect={() => (setOpen(false), onSnippet())} />
          </Menu>
        </Popover>
      )}
    </div>
  )
}
