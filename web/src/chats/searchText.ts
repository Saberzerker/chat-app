export type Part = { text: string; hit: boolean }

/** The words of a query as the server reads them: anything that is not a letter or digit separates words. */
export const wordsOf = (q: string) => q.split(/[^\p{L}\p{N}]+/u).filter(Boolean)

/**
 * A result's text cut to about `max` characters around the first match, as parts to show with <mark> on the hits.
 * A word matches at the start of a word (the server matches prefixes), in any case. No regex special character in a query can break it.
 */
export function highlight(text: string, query: string, max = 140): Part[] {
  const words = wordsOf(query).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const flat = text.replace(/\s+/g, ' ').trim()
  if (!words.length) return [{ text: flat.slice(0, max), hit: false }]
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(${words.join('|')})`, 'giu')
  const at = flat.search(re)
  let from = Math.max(0, at - 30)
  if (from > 0) from = Math.max(from, flat.lastIndexOf(' ', from) + 1) // do not start in the middle of a word
  const cut = flat.slice(from, from + max)
  const parts = cut.split(re).map((s, i) => ({ text: s, hit: i % 2 === 1 })).filter((p) => p.text)
  if (from > 0) parts.unshift({ text: '…', hit: false })
  if (from + max < flat.length) parts.push({ text: '…', hit: false })
  return parts
}

/** The `@name` being typed just before the caret: where it starts and what is typed after the @. */
export function mentionAt(text: string, caret: number): { start: number; query: string } | null {
  const m = /(^|\s)@([\p{L}\p{N}_.-]*)$/u.exec(text.slice(0, caret))
  return m ? { start: caret - m[2].length - 1, query: m[2] } : null
}

/** People whose username or name starts with what was typed, best five. */
export function suggest<T extends { username: string; display_name: string }>(people: readonly T[], query: string): T[] {
  const q = query.toLowerCase()
  return people.filter((p) => p.username.toLowerCase().startsWith(q) || p.display_name.toLowerCase().startsWith(q)).slice(0, 5)
}
