import type { ListItem } from '../api/api'
import { t } from '../lang/i18n'

// Names of people seen so far (list, chat members, search), so a message or a system line can name someone who is no longer in the member list.
const names = new Map<string, string>()
export const remember = (people: readonly { id: string; display_name: string }[]) => people.forEach((p) => names.set(p.id, p.display_name))
export const isKnown = (id: string) => names.has(id)
export const nameOf = (id: string) => names.get(id) ?? t('someone')
/** What a chat is called in a list: the group's name, or the other person's. */
export const chatName = (c: ListItem) => (c.type === 'group' ? c.name : c.other_user?.display_name) || t('someone')
