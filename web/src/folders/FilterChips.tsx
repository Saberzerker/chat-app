import type { Folder, ListItem } from '../api/api'
import { badge, t } from '../lang/i18n'
import { MoreIcon, PlusIcon } from './icons'
import type { Filter } from './filter'

/** All, Unread, Groups (once there are groups), the person's own folders, and + for a new one. Repo rooms are not built, so no Repos chip. */
export function FilterChips({ chats, own, filter, onPick, onNew, onOptions }: { chats: ListItem[]; own: Folder[]; filter: Filter; onPick: (f: Filter) => void; onNew: () => void; onOptions: (f: Folder) => void }) {
  const unread = chats.filter((c) => c.unread_count > 0).length
  const chip = (id: Filter, label: string, extra?: React.ReactNode) => (
    <button key={id} type="button" className="filter-chip" aria-pressed={filter === id} onClick={() => onPick(id)}>
      <bdi className="filter-name">{label}</bdi>
      {extra}
    </button>
  )
  return (
    <div role="group" aria-label={t('filtersLabel')} className="filter-row">
      {chip('all', t('filterAll'))}
      {chip(
        'unread',
        t('filterUnread'),
        unread > 0 && (
          <span className="badge">
            <span aria-hidden="true">{badge(unread)}</span>
            <span className="visually-hidden">{unread}</span>
          </span>
        ),
      )}
      {chats.some((c) => c.type === 'group') && chip('groups', t('filterGroups'))}
      {own.map((f) => [
        chip(f.id, f.name ?? ''),
        filter === f.id && (
          <button key={`${f.id}-more`} type="button" aria-haspopup="dialog" className="filter-chip filter-chip--icon" aria-label={t('folderOptions', { name: f.name ?? '' })} onClick={() => onOptions(f)}>
            <MoreIcon />
          </button>
        ),
      ])}
      <button type="button" className="filter-chip filter-chip--icon" aria-label={t('newFolder')} onClick={onNew}>
        <PlusIcon size={16} />
      </button>
    </div>
  )
}
