import { t } from '../lang/i18n'

// Names of people seen so far (list, chat members, search), so a message or a system line can name someone who is no longer in the member list.
const names = new Map<string, string>()
export const remember = (people: readonly { id: string; display_name: string }[]) => people.forEach((p) => names.set(p.id, p.display_name))
export const isKnown = (id: string) => names.has(id)
export const nameOf = (id: string) => names.get(id) ?? t('someone')
