import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Starts and stops the real server container from docker-compose.yml.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const HEALTH_URL = 'http://127.0.0.1:8080/api/v1/health'
const WAIT_MS = 300_000

function compose(...args: string[]): string {
  try {
    return execFileSync('docker', ['compose', ...args], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  } catch (e) {
    throw new Error(`docker compose ${args.join(' ')} failed: ${(e as { stderr?: string }).stderr}`)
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
  compose('up', '-d', '--build', 'server')
  if (!compose('ps', '--status', 'running', '-q', 'server').trim()) throw new Error('server container is not running')
  await waitFor(true)
}

export async function stopServer(): Promise<void> {
  compose('stop', '-t', '5', 'server')
  await waitFor(false)
}
