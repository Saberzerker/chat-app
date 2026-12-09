import { patchMe } from '../api/api'
import { saveLanguage, setLanguage, type LanguageCode } from '../lang/i18n'
import type { Me } from '../session/session'
import { isLocked } from '../setup/setupState'

/** Switch this device now and remember it on the profile for the next device. Alice and Bob are locked: nothing may try to change them. */
export function chooseLanguage(me: Me, code: LanguageCode) {
  saveLanguage(code)
  void setLanguage(code)
  if (!isLocked(me)) patchMe({ app_language: code }).catch(() => {}) // saved for next time; this device already switched
}
