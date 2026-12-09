/** The five public Firebase values (docs/setup.md Part 5). Any one missing means no web push: the prompt stays hidden. */
export type FirebaseKeys = { apiKey: string; projectId: string; messagingSenderId: string; appId: string; vapidKey: string }

export function firebaseKeys(env: Record<string, string | undefined> = import.meta.env): FirebaseKeys | null {
  const k = {
    apiKey: env.VITE_FIREBASE_API_KEY,
    projectId: env.VITE_FIREBASE_PROJECT_ID,
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: env.VITE_FIREBASE_APP_ID,
    vapidKey: env.VITE_FIREBASE_VAPID_KEY,
  }
  return Object.values(k).every(Boolean) ? (k as FirebaseKeys) : null
}
