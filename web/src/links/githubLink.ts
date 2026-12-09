import { parseMessage } from '../format/parse'

/** The first link in a message that points at a repo, pull request or issue on github.com (what the server previews). Other links get no card. */
export function cardLink(content: string): string | null {
  for (const b of parseMessage(content)) {
    if (b.t !== 'text') continue
    const stack = [...b.kids]
    for (let k = stack.shift(); k; k = stack.shift()) {
      if ('kids' in k) stack.unshift(...k.kids)
      else if (k.t === 'link' && isCardUrl(k.href)) return k.href
    }
  }
  return null
}

function isCardUrl(href: string): boolean {
  const u = new URL(href)
  if (u.protocol !== 'https:' || u.hostname !== 'github.com' || u.port || u.username || u.password) return false
  const p = u.pathname.replace(/^\/+|\/+$/g, '').split('/')
  return p.length === 2 || (p.length === 4 && (p[2] === 'pull' || p[2] === 'issues') && /^\d{1,9}$/.test(p[3]))
}
