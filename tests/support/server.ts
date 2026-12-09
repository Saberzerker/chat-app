import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, statSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { local } from './local'

// Starts and stops a SEPARATE server container for the tests (tests/docker-compose.yml, project chat-app-e2e,
// port 18080, local Supabase only). It never uses the live docker-compose.yml, the repo's .env or port 8080.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const COMPOSE_ARGS = ['compose', '-p', 'chat-app-e2e', '-f', 'tests/docker-compose.yml', '--env-file', 'tests/support/compose.env']
export const API_PORT = 18080
const HEALTH_URL = `http://127.0.0.1:${API_PORT}/api/v1/health`
const WAIT_MS = 300_000

// Parallel workers each call Compose, and two creating the same network at once fail: calls take turns (a lock directory).
function compose(...args: string[]): string {
  const dir = path.join(os.tmpdir(), 'chat-app-e2e-compose.lock')
  const pause = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200)
  for (const end = Date.now() + 120_000; ; pause()) {
    try {
      mkdirSync(dir)
      break
    } catch {
      if (statSync(dir).mtimeMs < Date.now() - 300_000) rmSync(dir, { recursive: true, force: true }) // left by a killed run
      if (Date.now() > end) break
    }
  }
  try {
    return composeNow(...args)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// The local Supabase values come from support/local.ts (asked once per run); they reach Compose only as environment.
function composeNow(...args: string[]): string {
  try {
    const l = local()
    return execFileSync('docker', [...COMPOSE_ARGS, ...args], {
      cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, E2E_DATABASE_PASSWORD: l.databasePassword, E2E_PUBLISHABLE_KEY: l.publishableKey, E2E_SECRET_KEY: l.secretKey, E2E_API_PORT: process.env.E2E_API_PORT, E2E_DB_PORT: process.env.E2E_DB_PORT },
    })
  } catch (e) {
    throw new Error(`docker compose ${args.join(' ')} failed: ${(e as { stderr?: string }).stderr ?? (e as Error).message}`)
  }
}

// Once per run (support/setup.ts): every later start reuses this image.
export function buildServerImage(): void {
  compose('build', 'server')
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
  if (await isHealthy()) return // already up: no Compose call needed
  compose('up', '-d')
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
