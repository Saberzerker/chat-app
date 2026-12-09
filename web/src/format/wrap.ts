export type Wrap = 'bold' | 'italic' | 'strike' | 'code' | 'block' | 'link'
const MARK = { bold: '**', italic: '*', strike: '~~', code: '`' } as const

/** The text after the toolbar button was used, and where the selection goes (the link's address is selected, ready to type). */
export function applyWrap(value: string, start: number, end: number, kind: Wrap): { value: string; start: number; end: number } {
  const sel = value.slice(start, end)
  const put = (mid: string, from: number, to: number) => ({ value: value.slice(0, start) + mid + value.slice(end), start: start + from, end: start + to })
  if (kind === 'block') {
    const lead = start > 0 && value[start - 1] !== '\n' ? '\n' : ''
    return put(`${lead}\`\`\`\n${sel}\n\`\`\``, lead.length + 4, lead.length + 4 + sel.length)
  }
  if (kind === 'link') return put(`[${sel}](https://)`, sel.length + 3, sel.length + 11)
  const m = MARK[kind]
  return put(m + sel + m, m.length, m.length + sel.length)
}
