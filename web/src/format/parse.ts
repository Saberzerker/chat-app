// A small markdown subset for messages: **bold**, *italic*, ~~strike~~, `code`, ```code blocks```, [text](url) and bare links.
// The result is a plain tree; the renderer turns it into React elements, never HTML.

export type Inline =
  | { t: 'text'; text: string }
  | { t: 'bold' | 'italic' | 'strike'; kids: Inline[] }
  | { t: 'code'; text: string }
  | { t: 'link'; href: string; text: string }
export type Block = { t: 'text'; kids: Inline[] } | { t: 'code'; lang: string; code: string }

/** Only http and https open; anything else (javascript:, data:, ...) is not a link. */
export function safeUrl(raw: string): string | null {
  try {
    const u = new URL(raw)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null
  } catch {
    return null
  }
}

const INLINE = /`([^`\n]+)`|\*\*(?=\S)(.+?)(?<=\S)\*\*|~~(?=\S)(.+?)(?<=\S)~~|\*(?=[^\s*])(.+?)(?<=[^\s*])\*|\[([^\]\n]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s<]+)/g

export function parseInline(s: string): Inline[] {
  const out: Inline[] = []
  const plain = (text: string) => text && (out.at(-1)?.t === 'text' ? ((out.at(-1) as { text: string }).text += text) : out.push({ t: 'text', text }))
  let at = 0
  for (const m of s.matchAll(INLINE)) {
    plain(s.slice(at, m.index))
    at = m.index + m[0].length
    if (m[1] !== undefined) out.push({ t: 'code', text: m[1] })
    else if (m[2] !== undefined) out.push({ t: 'bold', kids: parseInline(m[2]) })
    else if (m[3] !== undefined) out.push({ t: 'strike', kids: parseInline(m[3]) })
    else if (m[4] !== undefined) out.push({ t: 'italic', kids: parseInline(m[4]) })
    else if (m[5] !== undefined) {
      const href = safeUrl(m[6])
      if (href) out.push({ t: 'link', href, text: m[5] })
      else plain(m[0]) // javascript: and friends stay visible text
    } else {
      const url = m[7].replace(/[.,;:!?)\]]+$/, '') // trailing punctuation belongs to the sentence
      const href = safeUrl(url)
      if (href) out.push({ t: 'link', href, text: url })
      else plain(url)
      plain(m[7].slice(url.length))
    }
  }
  plain(s.slice(at))
  return out
}

/** Splits at ``` fences. A fence with no closing partner stays plain text. */
export function parseMessage(content: string): Block[] {
  const blocks: Block[] = []
  const text = (s: string) => {
    const t = s.replace(/^\n+|\n+$/g, '')
    if (t) blocks.push({ t: 'text', kids: parseInline(t) })
  }
  let at = 0
  for (const m of content.matchAll(/```([^\s`]*)[ \t]*\n?([\s\S]*?)```/g)) {
    text(content.slice(at, m.index))
    blocks.push({ t: 'code', lang: m[1], code: m[2].replace(/\n$/, '') })
    at = m.index + m[0].length
  }
  text(content.slice(at))
  return blocks
}
