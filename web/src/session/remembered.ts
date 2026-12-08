// What the browser may remember about a person: a username and how they signed in. Never a token.
export type Provider = 'github' | 'google'
export type Method = Provider | 'demo'
export type Account = { username: string; provider: Method }

const ACCOUNT = 'chat.account' // localStorage: lets "session expired" say who you were
const PENDING = 'chat.pending-login' // sessionStorage: which provider this tab started, so a failed login can say which

const METHODS: Method[] = ['github', 'google', 'demo']
export const DEMO_NAMES = ['alice', 'bob']
export const isProvider = (p: unknown): p is Provider => p === 'github' || p === 'google'

function read(store: () => Storage, key: string): string | null {
  try {
    return store().getItem(key)
  } catch {
    return null
  }
}
function write(store: () => Storage, key: string, value: string | null) {
  try {
    if (value === null) store().removeItem(key)
    else store().setItem(key, value)
  } catch {
    // Storage blocked: nothing is remembered, everything else still works.
  }
}

export function getAccount(): Account | null {
  try {
    const a = JSON.parse(read(() => localStorage, ACCOUNT) ?? 'null')
    if (typeof a?.username === 'string' && a.username.length <= 100 && METHODS.includes(a.provider) && (a.provider !== 'demo' || DEMO_NAMES.includes(a.username))) {
      return { username: a.username, provider: a.provider }
    }
  } catch {
    // Not JSON: treated as nothing remembered.
  }
  return null
}
export const rememberAccount = (a: Account) => write(() => localStorage, ACCOUNT, JSON.stringify(a))
export const forgetAccount = () => write(() => localStorage, ACCOUNT, null)

export const getPending = (): Provider | null => {
  const p = read(() => sessionStorage, PENDING)
  return isProvider(p) ? p : null
}
export const setPending = (p: Provider | null) => write(() => sessionStorage, PENDING, p)
