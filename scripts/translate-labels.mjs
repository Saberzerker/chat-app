// Fills web/src/lang/<code>.ts from en.ts with Cloudflare Workers AI (m2m100-1.2b, the model the server's CloudflareTranslator uses).
// Re-runnable: only labels missing from a language file are translated, so hand fixes stay and a stopped run just continues.
// A label whose placeholders ({n}, {name}…) or brand names don't survive is left out (English shows) and listed.
//
//   node --experimental-strip-types scripts/translate-labels.mjs [codes…]      (default: every language below)
//
// Needs CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN, from the environment or the root .env (the main checkout's, from a worktree).
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

const ALL = ['ar', 'es', 'fr', 'de', 'pt', 'it', 'hi', 'ja', 'zh', 'ko', 'ru', 'tr', 'id']
const BRANDS = ['GitHub', 'Google']
// Tokens the model leaves alone most often (tried on real labels: X0 kept 47 of 48, <0> 44 of 48, {name} 7 of 48); the second is a retry.
const MASKS = [(i) => `X${i}`, (i) => `<${i}>`]
const CONCURRENCY = 6

const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim()
const langDir = join(root, 'web/src/lang')

function loadEnv() {
  if (process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN) return
  const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' }).trim()
  const file = [join(root, '.env'), join(dirname(common), '.env')].find(existsSync)
  if (file) process.loadEnvFile(file)
  if (!process.env.CLOUDFLARE_ACCOUNT_ID || !process.env.CLOUDFLARE_API_TOKEN) {
    console.error('CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are not set (environment or root .env).')
    process.exit(1)
  }
}

class Stop extends Error {}

/** One call to the model; retries rate limits and server errors, throws Stop when the service stays unavailable. */
async function translate(text, target) {
  const url = `https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID.trim()}/ai/run/@cf/meta/m2m100-1.2b`
  for (let attempt = 0; ; attempt++) {
    let status = 0
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN.trim()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, source_lang: 'en', target_lang: target }),
        signal: AbortSignal.timeout(20_000),
      })
      status = res.status
      const out = res.ok ? (await res.json()).result?.translated_text : undefined
      if (typeof out === 'string') return out
    } catch {
      // network error or timeout: retried below
    }
    if ((status && status !== 429 && status < 500) || attempt === 4) throw new Stop(`Cloudflare answered HTTP ${status || 'no response'}`)
    await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt))
  }
}

/** Placeholders and brand names, each exactly once, in the order they appear. */
const tokensOf = (s) => s.match(new RegExp(`\\{\\w+\\}|${BRANDS.join('|')}`, 'g')) ?? []

/** Translates one string with its tokens masked; null if a token got lost or duplicated under every mask. */
export async function translateKeeping(s, target, call = translate) {
  const tokens = tokensOf(s)
  if (!s.replace(/\{\w+\}/g, '').replace(new RegExp(BRANDS.join('|'), 'g'), '').match(/\p{L}/u)) return s // nothing to translate
  for (const mask of MASKS) {
    let i = 0
    const out = await call(s.replace(new RegExp(`\\{\\w+\\}|${BRANDS.join('|')}`, 'g'), () => mask(i++)), target)
    const ok = tokens.every((_, j) => out.split(mask(j)).length === 2 && !new RegExp(`${mask(j).replace(/[<>]/g, '\\$&')}\\d`).test(out))
    if (ok) return tokens.reduce((acc, tok, j) => acc.replace(mask(j), () => tok), out.trim())
  }
  return null
}

/** A label in the target language, or null. Plural labels get every form the language uses (from Intl), "one" from English "one". */
async function translateLabel(label, code, cache) {
  const one = (s) => (cache.has(s) ? cache.get(s) : cache.set(s, translateKeeping(s, code)).get(s))
  if (typeof label === 'string') return one(label)
  const out = {}
  for (const form of new Intl.PluralRules(code).resolvedOptions().pluralCategories) {
    out[form] = await one(form === 'one' && label.one ? label.one : label.other)
    if (out[form] === null) return null
  }
  return out
}

const quote = (s) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`

/** The file, in en.ts order with en.ts's blank lines between groups. */
function render(code, strings, enSource) {
  const name = new Intl.DisplayNames(['en'], { type: 'language' }).of(code)
  const dir = code === 'ar' ? 'right to left' : 'left to right'
  const lines = [
    "import type { Label, en } from './en'",
    '',
    `// ${name}, ${dir}. Machine-translated by scripts/translate-labels.mjs, which only fills labels missing here, so fix any label by hand.`,
    '// Plural labels have every form the language uses. Anything left out shows in English.',
    `export const ${code}: Partial<Record<keyof typeof en, Label>> = {`,
  ]
  let blank = false
  for (const line of enSource.split(/\r?\n/).slice(enSource.split(/\r?\n/).findIndex((l) => l.startsWith('export const en')) + 1)) {
    if (!line.trim()) blank = true
    const key = /^ {2}(\w+):/.exec(line)?.[1]
    if (!key || !(key in strings)) continue
    if (blank && lines.at(-1) !== `export const ${code}: Partial<Record<keyof typeof en, Label>> = {`) lines.push('')
    blank = false
    const v = strings[key]
    if (typeof v === 'string') lines.push(`  ${key}: ${quote(v)},`)
    else lines.push(`  ${key}: {`, ...Object.entries(v).map(([f, s]) => `    ${f}: ${quote(s)},`), '  },')
  }
  lines.push('}', '')
  return lines.join('\n')
}

async function main() {
  loadEnv()
  const codes = process.argv.slice(2).length ? process.argv.slice(2) : ALL
  const { en } = await import(pathToFileURL(join(langDir, 'en.ts')).href)
  const enSource = readFileSync(join(langDir, 'en.ts'), 'utf8')
  let stopped = null
  for (const code of codes) {
    const file = join(langDir, `${code}.ts`)
    const existing = existsSync(file) ? (await import(pathToFileURL(file).href))[code] : {}
    const strings = Object.fromEntries(Object.entries(existing).filter(([k]) => k in en)) // a label English dropped goes too
    const todo = Object.keys(en).filter((k) => !(k in strings))
    const failed = []
    const cache = new Map()
    let next = 0
    await Promise.all(
      Array.from({ length: CONCURRENCY }, async () => {
        while (!stopped && next < todo.length) {
          const key = todo[next++]
          try {
            const v = await translateLabel(en[key], code, cache)
            if (v === null) failed.push(key)
            else strings[key] = v
          } catch (e) {
            if (!(e instanceof Stop)) throw e
            stopped = e.message
          }
        }
      }),
    )
    writeFileSync(file, render(code, strings, enSource))
    console.log(`${code}: ${todo.filter((k) => k in strings).length} translated, ${failed.length} fell back to English${failed.length ? `: ${failed.sort().join(', ')}` : ''}`)
    if (stopped) break
  }
  if (stopped) {
    console.error(`Stopped: ${stopped}. What was translated is saved; run again later to fill the rest.`)
    process.exit(1)
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main()
