import { local } from './local'

// Talks to the LOCAL Supabase only (its values come from support/local.ts, asked once per run; never stored or printed).

// A real email user with a real session, standing in for a GitHub/Google login (those cannot run locally).
// Returns the session's first refresh token and a cleanup function.
export async function createSession(): Promise<{ refreshToken: string; cleanUp: () => Promise<void> }> {
  const l = local()
  const env = { API_URL: l.apiUrl, PUBLISHABLE_KEY: l.publishableKey, SECRET_KEY: l.secretKey }
  const email = `e2e-${crypto.randomUUID()}@example.test`
  const password = `Pw-${crypto.randomUUID()}`
  const admin = { apikey: env.SECRET_KEY, 'content-type': 'application/json' }
  const made = await fetch(`${env.API_URL}/auth/v1/admin/users`, {
    method: 'POST', headers: admin, body: JSON.stringify({ email, password, email_confirm: true }),
  })
  if (!made.ok) throw new Error(`could not create the test user (${made.status})`)
  const id = (await made.json()).id as string
  const login = await fetch(`${env.API_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: env.PUBLISHABLE_KEY, 'content-type': 'application/json' }, body: JSON.stringify({ email, password }),
  })
  if (!login.ok) throw new Error(`could not sign the test user in (${login.status})`)
  const refreshToken = (await login.json()).refresh_token as string
  return {
    refreshToken,
    cleanUp: async () => {
      await fetch(`${env.API_URL}/auth/v1/admin/users/${id}`, { method: 'DELETE', headers: admin })
    },
  }
}
