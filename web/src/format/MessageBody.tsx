import type { ThemedToken } from 'shiki/core'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { t } from '../lang/i18n'
import { highlight } from './highlight'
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

/** The tokens as spans: React sets the color through the style object, so no HTML string is involved. */
function colored(lines: ThemedToken[][]): ReactNode {
  return lines.map((line, i) => (
    <span key={i}>
      {line.map((tk, j) => (
        <span key={j} style={{ color: tk.color, fontStyle: (tk.fontStyle ?? 0) & 1 ? 'italic' : undefined, fontWeight: (tk.fontStyle ?? 0) & 2 ? 700 : undefined }}>{tk.content}</span>
      ))}
      {i < lines.length - 1 && '\n'}
    </span>
  ))
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<number>(0)
  const [lines, setLines] = useState<{ code: string; tokens: ThemedToken[][] } | null>(null)
  useEffect(() => {
    let live = true
    highlight(code, lang).then((tokens) => live && tokens && setLines({ code, tokens }))
    return () => void (live = false)
  }, [code, lang])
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
      <pre className="code-pre" tabIndex={0}><code>{lines?.code === code ? colored(lines.tokens) : code}</code></pre>
    </div>
  )
}

/** A message's text as bubbles and code cards. `bubble` is the class string of the bubble; plain text is one bubble like before. */
export function MessageBody({ content, bubble }: { content: string; bubble: string }) {
  return parseMessage(content).map((b, i) =>
    b.t === 'code' ? <CodeBlock key={i} lang={b.lang} code={b.code} /> : (
      <div key={i} className={bubble} dir="auto">{inline(b.kids)}</div>
    ),
  )
}
