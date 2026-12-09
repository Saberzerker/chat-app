import { useState } from 'react'
import type { Folder } from '../api/api'
import { useApp } from '../app/context'
import { ProfileMenu } from '../app/ProfileMenu'
import { closeModal, inArchive, openModal, useRoute } from '../app/route'
import { t } from '../lang/i18n'
import { NewMenuItems } from '../newchat/NewMenu'
import { openNewChat, openNewMenu } from '../newchat/open'
import { Button } from '../shared/Button'
import { Popover } from '../shared/Menu'
import { ArchivedPane } from '../folders/ArchivedPane'
import { applyFilter, type Filter } from '../folders/filter'
import { FilterChips } from '../folders/FilterChips'
import { FolderMenu } from '../folders/FolderMenu'
import { NewFolder } from '../folders/NewFolder'
import { useFolders } from '../folders/useFolders'
import { Link } from '../shared/Link'
import { ChatRows } from './ChatRows'

/** The chat list column: title, New, and the chats (screens 12, 13 and 14). */
export function ChatsPane({ wide }: { wide: boolean }) {
  const { me, chats: all, reloadChats } = useApp()
  const chats = all.filter((c) => c.type !== 'repo') // repo rooms have their own page
  const route = useRoute()
  const menuOpen = route.modal?.kind === 'new-menu'
  const archivedView = inArchive(route.path)
  const [filter, setFilter] = useState<Filter>('all')
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<Folder | null>(null)
  const folders = useFolders(archivedView)
  const shown = filter === 'all' || filter === 'unread' || filter === 'groups' || folders.own.some((f) => f.id === filter) ? filter : 'all' // a folder that is gone
  if (archivedView) return <ArchivedPane wide={wide} onChanged={folders.load} />
  const rows = applyFilter(chats, shown)
  return (
    <section aria-label={t('chats')} className="chats-pane">
      <div className="chats-head">
        {!wide && <ProfileMenu me={me} placement="down" className="avatar-btn avatar-btn--phone" />}
        <h1 className="chats-title" tabIndex={-1} data-focus-home>
          {t('chats')}
        </h1>
        <button type="button" data-popover-trigger aria-haspopup={wide ? 'menu' : 'dialog'} aria-expanded={menuOpen} className="chip btn-primary new-btn" onClick={() => (menuOpen ? closeModal() : openNewMenu())}>
          {t('newButton')}
        </button>
        {wide && menuOpen && (
          <Popover className="new-popover" onClose={closeModal}>
            <NewMenuItems />
          </Popover>
        )}
      </div>
      {chats.length > 0 && <FilterChips chats={chats} own={folders.own} filter={shown} onPick={setFilter} onNew={() => setCreating(true)} onOptions={setEditing} />}
      {folders.archived > 0 && (
        <Link to="/archived" className="archived-link">
          {t('archivedLink', { n: folders.archived })}
        </Link>
      )}
      {chats.length === 0 ? <EmptyChats /> : rows.length === 0 ? <EmptyFilter filter={shown} /> : <ChatRows wide={wide} items={rows} own={folders.own} onChanged={folders.load} />}
      {editing && (
        <FolderMenu
          folder={editing}
          onClose={() => setEditing(null)}
          onChanged={(deleted) => {
            if (deleted) setFilter('all')
            folders.load()
          }}
        />
      )}
      {creating && (
        <NewFolder
          chats={chats}
          onClose={() => setCreating(false)}
          onDone={(id) => {
            setCreating(false)
            setFilter(id)
            folders.load()
            reloadChats()
          }}
        />
      )}
    </section>
  )
}

function EmptyFilter({ filter }: { filter: Filter }) {
  const unread = filter === 'unread'
  return (
    <div className="empty-filter">
      <h2 className="empty-filter-title">{unread ? t('noUnread') : t('folderEmpty')}</h2>
      {!unread && <p className="muted">{t('folderEmptyHelp')}</p>}
    </div>
  )
}

function EmptyChats() {
  return (
    <div className="empty-chats">
      <div aria-hidden="true" className="empty-art">
        <span className="empty-bubble empty-bubble--a" />
        <span className="empty-bubble empty-bubble--b" />
      </div>
      <h2 className="empty-title">{t('noChatsTitle')}</h2>
      <p className="empty-text">{t('noChatsBody')}</p>
      <div className="empty-actions">
        <Button variant="primary" size="md" className="btn--pill" onClick={openNewChat}>
          {t('findSomeone')}
        </Button>
        <Button variant="secondary" size="md" className="btn--pill" onClick={() => openModal({ kind: 'open-invite' })}>
          {t('openInviteLink')}
        </Button>
      </div>
    </div>
  )
}
