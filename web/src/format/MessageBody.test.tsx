import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useRef, useState } from 'react'
import { expect, test, vi } from 'vitest'
import { Composer } from '../chats/Composer'
import { MessageBody } from './MessageBody'

const show = (content: string) => render(<MessageBody content={content} bubble="bubble" />)

test('formats render as elements', () => {
  const { container } = show('**b** *i* ~~s~~ `c` [l](https://a.dev)')
  expect(container.querySelector('strong')?.textContent).toBe('b')
  expect(container.querySelector('em')?.textContent).toBe('i')
  expect(container.querySelector('s')?.textContent).toBe('s')
  expect(container.querySelector('code')?.textContent).toBe('c')
  const a = screen.getByRole('link', { name: 'l' })
  expect(a).toHaveAttribute('href', 'https://a.dev/')
  expect(a).toHaveAttribute('rel', expect.stringContaining('noopener'))
})

test('script tags and javascript: links are only text', () => {
  const { container } = show('<script>alert(1)</script> [x](javascript:alert(1)) <b>hi</b>')
  expect(container.querySelector('script, a, b')).toBeNull()
  expect(container.textContent).toBe('<script>alert(1)</script> [x](javascript:alert(1)) <b>hi</b>')
})

test('a code block shows its language and Copy copies the code', async () => {
  const user = userEvent.setup()
  const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
  show('hi\n```ts\nlet a = 1\n```')
  expect(screen.getByText('ts')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Copy' }))
  expect(write).toHaveBeenCalledWith('let a = 1')
  expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
})

function Box() {
  const [v, setV] = useState('hello world')
  const ref = useRef<HTMLTextAreaElement>(null)
  return <Composer placeholder="Message Bob" value={v} onChange={setV} onSend={() => true} disabled={false} boxRef={ref} />
}
const input = () => screen.getByRole('textbox') as HTMLTextAreaElement
const select = (a: number, b: number) => {
  input().focus()
  input().setSelectionRange(a, b)
  input().dispatchEvent(new Event('select'))
}

test('the toolbar shows over selected text and wraps it, by mouse', async () => {
  const user = userEvent.setup()
  render(<Box />)
  expect(screen.queryByRole('toolbar')).toBeNull()
  select(6, 11)
  expect(await screen.findByRole('toolbar', { name: 'Text formatting' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Bold' }))
  expect(input().value).toBe('hello **world**')
  expect(input().value.slice(input().selectionStart, input().selectionEnd)).toBe('world') // still selected
})

test('the toolbar works from the keyboard: Tab into it, arrows, Enter; Esc returns to the text', async () => {
  const user = userEvent.setup()
  render(<Box />)
  select(0, 5)
  await screen.findByRole('toolbar')
  await user.tab()
  expect(screen.getByRole('button', { name: 'Bold' })).toHaveFocus()
  await user.keyboard('{ArrowRight}')
  expect(screen.getByRole('button', { name: 'Italic' })).toHaveFocus()
  await user.keyboard('{Enter}')
  expect(input().value).toBe('*hello* world')
  expect(input()).toHaveFocus()
  select(0, 1)
  await screen.findByRole('toolbar')
  await user.tab()
  await user.keyboard('{Escape}')
  expect(input()).toHaveFocus()
})

test('Ctrl+B wraps the selection', async () => {
  const user = userEvent.setup()
  render(<Box />)
  select(0, 5)
  await user.keyboard('{Control>}b{/Control}')
  expect(input().value).toBe('**hello** world')
})

test('code in a known language gets colors, as spans; text in it stays text; unknown languages stay plain', async () => {
  const { container } = show('```ts\nconst a = "<script>x</script>"\n```\n```nope\nconst b = 1\n```')
  const pres = container.querySelectorAll('pre')
  await vi.waitFor(() => expect(pres[0].querySelectorAll('span[style]').length).toBeGreaterThan(2), { timeout: 5000 })
  expect(pres[0].textContent).toBe('const a = "<script>x</script>"')
  expect(pres[0].querySelector('script')).toBeNull()
  expect(pres[1].querySelector('span')).toBeNull()
  expect(pres[1].textContent).toBe('const b = 1')
})
