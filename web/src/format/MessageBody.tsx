import { useEffect, useRef, useState, type ReactNode } from 'react'
import { t } from '../lang/i18n'
import { Code } from './Code'
import { parseMessage, type Inline } from './parse'

function inline(kids: Inline[]): ReactNode[] {
  return kids.map((k, i) => {
    switch (k.t) {
      case 'text':
        return k.text
      case 'bold':
        return <strong key={i}>{inline(k.kids)}</strong>
      case 'italic':
        return <em key={i}>{inline(k.kids)}</em>
      case 'strike':
        return <s key={i}>{inline(k.kids)}</s>
      case 'code':
        return <code key={i} className="fmt-code">{k.text}</code>
      case 'link':
        return <a key={i} className="fmt-link" href={k.href} target="_blank" rel="noopener noreferrer nofollow">{k.text}</a>
    }
  })
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<number>(0)
  useEffect(() => () => clearTimeout(timer.current), [])
  const copy = () => {
    navigator.clipboard?.writeText(code).then(() => {
      setCopied(true)
      clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(false), 2000)
    }, () => {})
  }
  return (
    <div className="code-block">
      <div className="code-head">
        <span className="code-lang">{lang}</span>
        <button type="button" className="btn-secondary code-copy" onClick={copy}>
          {copied ? t('copied') : t('copyCode')}
        </button>
        <span className="visually-hidden" role="status">{copied ? t('copied') : ''}</span>
      </div>
      <pre className="code-pre" tabIndex={0}><Code code={code} lang={lang} /></pre>
    </div>
  )
}

/**
 * A message's text as bubbles and code cards. `bubble` is the class string of the bubble; plain text is one bubble like before.
 * `lead` (the sender's name) goes in the first bubble and `tail` (the "edited" mark) in the last; a code card at either end gets a bubble of its own for it.
 */
export function MessageBody({ content, bubble, lead, tail }: { content: string; bubble: string; lead?: ReactNode; tail?: ReactNode }) {
  const blocks = parseMessage(content)
  const last = blocks.length - 1
  const own = (key: string, kids: ReactNode) => (kids ? <div key={key} className={bubble} dir="auto">{kids}</div> : null)
  // A file with no text has no blocks: its sender, files and upload cards still need a bubble.
  if (!blocks.length) return lead || tail ? own('only', <>{lead}{tail}</>) : null
  return [
    blocks[0]?.t === 'code' ? own('lead', lead) : null,
    ...blocks.map((b, i) =>
      b.t === 'code' ? <CodeBlock key={i} lang={b.lang} code={b.code} /> : (
        <div key={i} className={bubble} dir="auto">{i === 0 && lead}{inline(b.kids)}{i === last && tail}</div>
      ),
    ),
    blocks[last]?.t === 'code' ? own('tail', tail) : null,
  ]
}
