import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Starts and stops a SEPARATE server container for the tests (tests/docker-compose.yml, project chat-app-e2e,
// port 18080, local Supabase only). It never uses the live docker-compose.yml, the repo's .env or port 8080.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const COMPOSE_ARGS = ['compose', '-p', 'chat-app-e2e', '-f', 'tests/docker-compose.yml', '--env-file', 'tests/support/compose.env']
export const API_PORT = 18080
const HEALTH_URL = `http://127.0.0.1:${API_PORT}/api/v1/health`
// Must equal SUPABASE_URL in tests/docker-compose.yml: local tokens carry this issuer.
const LOCAL_API_URL = 'http://127.0.0.1:55321'
const WAIT_MS = 300_000

// Asks the running local Supabase for its values (never printed or stored).
function localSupabase(): Record<string, string> {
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
  if (env.API_URL !== LOCAL_API_URL || !env.DB_URL) throw new Error(`${hint} (and its API must be at ${LOCAL_API_URL})`)
  return env
}

function compose(...args: string[]): string {
  try {
    const local = localSupabase()
    const password = new URL(local.DB_URL).password
    return execFileSync('docker', [...COMPOSE_ARGS, ...args], {
      cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, E2E_DATABASE_PASSWORD: password, E2E_PUBLISHABLE_KEY: local.PUBLISHABLE_KEY },
    })
  } catch (e) {
    throw new Error(`docker compose ${args.join(' ')} failed: ${(e as { stderr?: string }).stderr ?? (e as Error).message}`)
  }
}

async function isHealthy(): Promise<boolean> {
  try {
    const r = await fetch(HEALTH_URL, { signal: AbortSignal.timeout(2000) })
    return r.ok && (await r.json()).status === 'ok'
  } catch {
    return false
  }
}

async function waitFor(healthy: boolean): Promise<void> {
  const end = Date.now() + WAIT_MS
  while ((await isHealthy()) !== healthy) {
    if (Date.now() > end) throw new Error(`server did not become ${healthy ? 'healthy' : 'unreachable'} in time`)
    await new Promise((r) => setTimeout(r, 500))
  }
}

export async function startServer(): Promise<void> {
  compose('up', '-d', '--build')
  if (!compose('ps', '--status', 'running', '-q', 'server').trim()) throw new Error('server container is not running')
  await waitFor(true)
}

export async function stopServer(): Promise<void> {
  compose('stop', '-t', '5')
  await waitFor(false)
}

// Removes the test containers (used once, after the whole run).
export async function removeServer(): Promise<void> {
  compose('down', '-t', '5')
}
