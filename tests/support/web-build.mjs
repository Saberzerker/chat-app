// Builds the website for the browser tests, unless web/dist was built from the same inputs already. The inputs are every
// file under web/src and web/public, the config and lock files, and the Supabase address and publishable key the build embeds.
import { createHash } from 'node:crypto'
import { execSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'web')
const dist = path.join(web, 'dist')
const marker = path.join(dist, '.e2e-build-inputs')

function files(dir, out = []) {
  for (const name of readdirSync(dir).sort()) {
    const p = path.join(dir, name)
    if (statSync(p).isDirectory()) files(p, out)
    else out.push(p)
  }
  return out
}

const hash = createHash('sha256')
for (const f of [...files(path.join(web, 'src')), ...files(path.join(web, 'public')), ...['package.json', 'package-lock.json', 'vite.config.ts', 'index.html', 'tsconfig.app.json', 'tsconfig.json', 'tsconfig.node.json', 'vercel.json'].map((n) => path.join(web, n))]) {
  hash.update(path.relative(web, f) + '\0').update(readFileSync(f)).update('\0')
}
hash.update(`${process.env.VITE_SUPABASE_URL ?? ''}\0${process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? ''}`)
const want = hash.digest('hex')

if (existsSync(path.join(dist, 'index.html')) && existsSync(marker) && readFileSync(marker, 'utf8') === want) {
  console.log('web/dist is up to date: not rebuilding')
} else {
  execSync('npm run build', { cwd: web, stdio: 'inherit' })
  writeFileSync(marker, want) // written after the build: vite empties dist first
}
