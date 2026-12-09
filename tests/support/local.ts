import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// The ONE place that asks the running local Supabase for its values (`supabase status` takes seconds, so it is
// asked once per test run, by support/setup.ts). The values live only in this process's environment: never written
// to a file and never printed. Test workers inherit them.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
// The ports come from `supabase status`, so a stage's own stack (supabase-per-stage) works too; the shared stack
// (55321 / 55322) is what a worktree without a stage uses.

export interface Local {
  apiUrl: string
  publishableKey: string
  secretKey: string
  databasePassword: string
}

// Called once per run: by playwright.config.ts (the website's dev server needs the values at its start) and again, harmlessly, by globalSetup.
export function askLocalSupabase(): void {
  if (process.env.E2E_API_URL) return
  const hint = 'Local Supabase is not running. From the repo root: npx supabase@2.122.0 start'
  let out: string
  try {
    out = execFileSync('npx', ['--yes', 'supabase@2.122.0', 'status', '-o', 'env'], {
      cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32',
    })
  } catch {
    throw new Error(hint)
  }
  const env: Record<string, string> = {}
  for (const m of out.matchAll(/^(\w+)="?(.*?)"?\r?$/gm)) env[m[1]] = m[2]
  // The server checks a token's issuer against SUPABASE_URL, and local tokens say 127.0.0.1: only that host works.
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(env.API_URL ?? '') || !env.DB_URL || !env.PUBLISHABLE_KEY || !env.SECRET_KEY) {
    throw new Error(`${hint} (its API must be at http://127.0.0.1:<port>)`)
  }
  process.env.E2E_API_URL = env.API_URL
  process.env.E2E_API_PORT = new URL(env.API_URL).port
  process.env.E2E_DB_PORT = String(new URL(env.DB_URL).port)
  process.env.E2E_PUBLISHABLE_KEY = env.PUBLISHABLE_KEY
  process.env.E2E_SECRET_KEY = env.SECRET_KEY
  process.env.E2E_DATABASE_PASSWORD = new URL(env.DB_URL).password
}

/** The local API's port, for the test server and the bridge in tests/docker-compose.yml. */
export const apiPort = () => process.env.E2E_API_PORT!

export function local(): Local {
  const e = process.env
  if (!e.E2E_API_URL || !e.E2E_PUBLISHABLE_KEY || !e.E2E_SECRET_KEY || !e.E2E_DATABASE_PASSWORD) {
    throw new Error('The local Supabase values are missing: run the tests with `npx playwright test` (support/setup.ts asks for them once).')
  }
  return { apiUrl: e.E2E_API_URL, publishableKey: e.E2E_PUBLISHABLE_KEY, secretKey: e.E2E_SECRET_KEY, databasePassword: e.E2E_DATABASE_PASSWORD }
}
