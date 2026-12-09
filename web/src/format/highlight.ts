import type { HighlighterCore, ThemedToken } from 'shiki/core'

// A small fixed set, each its own chunk loaded only when a block in that language is shown. Anything else stays plain text.
const LANGS: Record<string, () => Promise<unknown>> = {
  javascript: () => import('@shikijs/langs/javascript'),
  typescript: () => import('@shikijs/langs/typescript'),
  tsx: () => import('@shikijs/langs/tsx'),
  jsx: () => import('@shikijs/langs/jsx'),
  json: () => import('@shikijs/langs/json'),
  python: () => import('@shikijs/langs/python'),
  shellscript: () => import('@shikijs/langs/shellscript'),
  java: () => import('@shikijs/langs/java'),
  go: () => import('@shikijs/langs/go'),
  rust: () => import('@shikijs/langs/rust'),
  c: () => import('@shikijs/langs/c'),
  cpp: () => import('@shikijs/langs/cpp'),
  csharp: () => import('@shikijs/langs/csharp'),
  kotlin: () => import('@shikijs/langs/kotlin'),
  sql: () => import('@shikijs/langs/sql'),
  html: () => import('@shikijs/langs/html'),
  css: () => import('@shikijs/langs/css'),
  yaml: () => import('@shikijs/langs/yaml'),
  diff: () => import('@shikijs/langs/diff'),
  markdown: () => import('@shikijs/langs/markdown'),
}
const ALIAS: Record<string, string> = { js: 'javascript', mjs: 'javascript', cjs: 'javascript', ts: 'typescript', py: 'python', sh: 'shellscript', bash: 'shellscript', shell: 'shellscript', zsh: 'shellscript', rs: 'rust', cs: 'csharp', 'c#': 'csharp', 'c++': 'cpp', kt: 'kotlin', yml: 'yaml', md: 'markdown', patch: 'diff' }
const THEME = 'github-dark' // every app theme is dark
const MAX = 20000 // characters; longer code stays plain

let core: Promise<HighlighterCore> | undefined
const loaded = new Map<string, Promise<void>>()

/** Colored tokens per line, or null when the language is unknown, the code is long, or loading failed (the caller shows plain text). */
export async function highlight(code: string, lang: string): Promise<ThemedToken[][] | null> {
  const name = ALIAS[lang.toLowerCase()] ?? lang.toLowerCase()
  if (!Object.hasOwn(LANGS, name) || code.length > MAX) return null
  try {
    core ??= (async () => {
      const [{ createHighlighterCore }, { createJavaScriptRegexEngine }, theme] = await Promise.all([import('shiki/core'), import('shiki/engine/javascript'), import('@shikijs/themes/github-dark')])
      return createHighlighterCore({ themes: [theme.default], langs: [], engine: createJavaScriptRegexEngine() })
    })()
    const h = await core
    if (!loaded.has(name)) loaded.set(name, h.loadLanguage(LANGS[name]() as never))
    await loaded.get(name)
    return h.codeToTokens(code, { lang: name, theme: THEME }).tokens
  } catch {
    core = undefined // try again next time
    loaded.delete(name)
    return null
  }
}
