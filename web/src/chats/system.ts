import type { Message } from '../api/api'
import { t } from '../lang/i18n'
import { nameOf } from './people'

type Event = { event?: string; actor_id?: string; user_id?: string; user_ids?: string[]; name?: string }

/** The text of a group's system message ("Ana added Bob"), or null for an event this screen does not show. The content is JSON written by the server. */
export function systemText(m: Message, meId: string): string | null {
  let e: Event
  try {
    e = JSON.parse(m.content) as Event
  } catch {
    return null
  }
  const who = (id: string | undefined) => (id === meId ? t('you') : nameOf(id ?? ''))
  const actor = who(e.actor_id ?? m.sender_id)
  switch (e.event) {
    case 'created':
      return t('sysCreated', { actor })
    case 'renamed':
      return t('sysRenamed', { actor, name: e.name ?? '' })
    case 'added':
      return t('sysAdded', { actor, names: (e.user_ids ?? []).map(who).join(', ') })
    case 'removed':
      return t('sysRemoved', { actor, name: who(e.user_id) })
    case 'left':
      return t('sysLeft', { actor: who(e.user_id ?? m.sender_id) })
    case 'made_admin':
      return t('sysMadeAdmin', { actor, name: who(e.user_id) })
    case 'admin_removed':
      return t('sysAdminRemoved', { actor, name: who(e.user_id) })
    default:
      return null
  }
}

/** How you stopped being in a group, from its system line at `leftAt`: you left, or someone (`by`, a name) removed you. */
export function goneInfo(messages: Message[], leftAt: number): { left: boolean; by: string | null } {
  const m = messages.findLast((x) => x.kind === 'system' && x.seq === leftAt)
  try {
    const e = m && (JSON.parse(m.content) as Event)
    if (e && e.event === 'removed' && e.actor_id) return { left: false, by: nameOf(e.actor_id) }
    if (e && e.event === 'left') return { left: true, by: null }
  } catch {
    // content we cannot read: say it in general terms
  }
  return { left: false, by: null }
}
