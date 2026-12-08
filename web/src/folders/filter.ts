import type { ListItem } from '../api/api'

/** 'all', 'unread', 'groups', or the id of one of the person's own folders. */
export type Filter = string

export const applyFilter = (chats: ListItem[], filter: Filter): ListItem[] =>
  filter === 'all' ? chats : filter === 'unread' ? chats.filter((c) => c.unread_count > 0) : filter === 'groups' ? chats.filter((c) => c.type === 'group') : chats.filter((c) => c.folder_ids?.includes(filter))
