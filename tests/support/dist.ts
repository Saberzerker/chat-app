import { readFileSync, existsSync, statSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { API_PORT } from './server'

// Serves the BUILT website (web/dist) with exactly the headers web/vercel.json sends, forwarding /api to the test server,
// so the site is tried under its real Content Security Policy. Vercel's own rewrite rules are what vercel.json says; here
// we copy their effect: /api goes to the server, anything else that is not a file gets index.html.
const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'web')
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' }

// vercel.json's connect-src lists only the LIVE Supabase, so the local Realtime socket is refused under the built site's
// policy. The browser tests ignore that one address and nothing else; every other violation still fails.
export const localRealtime = new RegExp(`127\\.0\\.0\\.1:${process.env.E2E_API_PORT}`)

export function cspFromVercelJson(): string {
  const cfg = JSON.parse(readFileSync(path.join(WEB, 'vercel.json'), 'utf8'))
  const rule = cfg.headers.find((h: { source: string }) => h.source === '/(.*)')
  return rule.headers.find((h: { key: string }) => h.key === 'Content-Security-Policy').value
}

export async function serveDist(): Promise<{ site: string; close: () => Promise<void> }> {
  const csp = cspFromVercelJson()
  const server = http.createServer((req, res) => {
    if (req.url!.startsWith('/api/')) {
      // The server accepts refresh/login only from its own SITE_URL (http://localhost:5173); a stand-in for Vercel's forwarding.
      const up = http.request({ host: '127.0.0.1', port: API_PORT, path: req.url, method: req.method, headers: { ...req.headers, host: `127.0.0.1:${API_PORT}`, origin: 'http://localhost:5173' } }, (r) => {
        res.writeHead(r.statusCode!, r.headers)
        r.pipe(res)
      })
      up.on('error', () => res.writeHead(502).end())
      req.pipe(up)
      return
    }
    const pathname = decodeURIComponent(new URL(req.url!, 'http://x').pathname)
    let file = path.join(WEB, 'dist', pathname)
    if (!file.startsWith(path.join(WEB, 'dist')) || !existsSync(file) || !statSync(file).isFile()) file = path.join(WEB, 'dist', 'index.html')
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'Content-Security-Policy': csp })
    res.end(readFileSync(file))
  })
  // Port 0: a free port, so two runs of this at once (one per width) never clash.
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  const { port } = server.address() as { port: number }
  return { site: `http://localhost:${port}`, close: () => new Promise<void>((ok) => server.close(() => ok())) }
}
