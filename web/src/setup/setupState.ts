import { chosenLanguage, LANGUAGES, setLanguage } from '../lang/i18n'
import { DEMO_NAMES } from '../session/remembered'
import type { Me } from '../session/session'

// Who sees the first-run setup. The server has no "finished setup" field, so this browser remembers it per account id
// (an id is not secret). Skipping counts as finishing.
const KEY = (id: string) => `chat.setup-done.${id}`

/** Alice and Bob: their profiles are locked on the server (PATCH /me answers 403), so nothing may try to change them. */
export const isLocked = (me: Pick<Me, 'username'>) => DEMO_NAMES.includes(me.username)

export function isSetupDone(id: string): boolean {
  try {
    return localStorage.getItem(KEY(id)) === '1'
  } catch {
    return false
  }
}
export function markSetupDone(id: string) {
  try {
    localStorage.setItem(KEY(id), '1')
  } catch {
    // Storage blocked: setup may show again next visit, which is harmless.
  }
}

/** A real person with no chats who has not finished or skipped setup in this browser. */
export function shouldShowSetup(me: Pick<Me, 'id' | 'username'>, chatCount: number): boolean {
  return !isLocked(me) && chatCount === 0 && !isSetupDone(me.id)
}

/** On a new device the language saved in the profile wins, unless the person already picked one here. */
export function adoptProfileLanguage(me: Pick<Me, 'app_language'>) {
  const saved = LANGUAGES.find((l) => l.code === me.app_language)
  if (chosenLanguage() === null && saved) void setLanguage(saved.code)
}
