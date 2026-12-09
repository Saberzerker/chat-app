import type { ThemedToken } from 'shiki/core'
import { useEffect, useState, type ReactNode } from 'react'
import { highlight } from './highlight'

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

/** A `<code>` that shows plain text first and colors itself once the language has loaded. Unknown languages stay plain. */
export function Code({ code, lang }: { code: string; lang: string }) {
  const [lines, setLines] = useState<{ code: string; tokens: ThemedToken[][] } | null>(null)
  useEffect(() => {
    let live = true
    highlight(code, lang).then((tokens) => live && tokens && setLines({ code, tokens }))
    return () => void (live = false)
  }, [code, lang])
  return <code>{lines?.code === code ? colored(lines.tokens) : code}</code>
}
