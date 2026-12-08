import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Talks to the LOCAL Supabase only (its values come from `supabase status`, never stored or printed).
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

function status(): Record<string, string> {
  const out = execFileSync('npx', ['--yes', 'supabase@2.122.0', 'status', '-o', 'env'], {
    cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32',
  })
  const env: Record<string, string> = {}
  for (const m of out.matchAll(/^(\w+)="?(.*?)"?\r?$/gm)) env[m[1]] = m[2]
  return env
}

// A real email user with a real session, standing in for a GitHub/Google login (those cannot run locally).
// Returns the session's first refresh token and a cleanup function.
export async function createSession(): Promise<{ refreshToken: string; cleanUp: () => Promise<void> }> {
  const env = status()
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
