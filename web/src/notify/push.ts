import { ApiError, deviceSeen, registerDevice } from '../api/api'
import { firebaseKeys, type FirebaseKeys } from './config'

/** What the person chose on this browser: 'on' (allowed) or 'later' (said "Not now": never asked again, Notifications settings still work). */
export type Choice = 'on' | 'later'
const choiceKey = (meId: string) => `chat.notify.${meId}`
const deviceKey = (meId: string) => `chat.device.${meId}`
export const savedChoice = (meId: string): Choice | null => {
  const v = localStorage.getItem(choiceKey(meId))
  return v === 'on' || v === 'later' ? v : null
}
export const saveChoice = (meId: string, c: Choice) => localStorage.setItem(choiceKey(meId), c)

const supported = () => typeof Notification !== 'undefined' && 'serviceWorker' in navigator

/** The prompt (screen 405) shows once: keys set, the browser can do it, nothing decided yet and the browser has not been asked. */
export function shouldAsk(meId: string, keys: FirebaseKeys | null = firebaseKeys()): boolean {
  return !!keys && supported() && Notification.permission === 'default' && savedChoice(meId) === null
}

export type PushIO = { permission: () => Promise<NotificationPermission>; token: (keys: FirebaseKeys) => Promise<string> }
/** The real browser calls. Firebase loads only here, so a site without keys never downloads it. */
const browserIO: PushIO = {
  permission: () => Notification.requestPermission(),
  async token(keys) {
    const [{ initializeApp }, { getMessaging, getToken }] = await Promise.all([import('firebase/app'), import('firebase/messaging')])
    const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js')
    const app = initializeApp({ apiKey: keys.apiKey, projectId: keys.projectId, messagingSenderId: keys.messagingSenderId, appId: keys.appId })
    return getToken(getMessaging(app), { vapidKey: keys.vapidKey, serviceWorkerRegistration: registration })
  },
}

/** 'on' registered; 'denied' the person (or browser) said no; 'failed' something broke and can be tried again; 'off' no keys. */
export type Outcome = 'on' | 'denied' | 'failed' | 'off'

/** Ask the browser, get this browser's token from Firebase and give it to the server. */
export async function enablePush(meId: string, keys: FirebaseKeys | null = firebaseKeys(), io: PushIO = browserIO): Promise<Outcome> {
  if (!keys || !supported()) return 'off'
  try {
    if ((await io.permission()) !== 'granted') return 'denied'
    const { id } = await registerDevice(await io.token(keys))
    localStorage.setItem(deviceKey(meId), id)
    saveChoice(meId, 'on')
    return 'on'
  } catch {
    return 'failed'
  }
}

export const SEEN_MS = 60_000
/**
 * While the app is open: once a minute tell the server this device is online (so it sends no push).
 * An allowed browser that has no device id yet (a new login here) registers quietly first. Returns the stop function.
 */
export function startPresence(meId: string, keys: FirebaseKeys | null = firebaseKeys(), io: PushIO = browserIO): () => void {
  if (!keys || !supported() || savedChoice(meId) !== 'on' || Notification.permission !== 'granted') return () => {}
  let stopped = false
  const ping = async () => {
    let id = localStorage.getItem(deviceKey(meId))
    if (!id) {
      await enablePush(meId, keys, io)
      id = localStorage.getItem(deviceKey(meId))
    }
    if (stopped || !id) return
    try {
      await deviceSeen(id)
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) localStorage.removeItem(deviceKey(meId)) // the server forgot it: register again next time
    }
  }
  void ping()
  const timer = setInterval(() => void ping(), SEEN_MS)
  return () => {
    stopped = true
    clearInterval(timer)
  }
}
