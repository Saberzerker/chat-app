import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { MediaViewer } from './MediaViewer'

vi.mock('./upload', () => ({ linkFor: vi.fn(async () => 'https://files.test/a.png') }))
const file = { id: 'a1', kind: 'image' as const, file_name: 'a.png', mime_type: 'image/png', size_bytes: 5, width: null, height: null, duration_ms: null, has_thumbnail: false }

test('Forward in the viewer hands over the message of the file being shown', async () => {
  const onForward = vi.fn()
  render(<MediaViewer items={[{ file, sender: 'bob', at: new Date().toISOString(), messageId: 'm9' }]} startId="a1" onClose={() => {}} onForward={onForward} />)
  await userEvent.click(screen.getByRole('button', { name: 'Forward' }))
  expect(onForward).toHaveBeenCalledWith('m9')
})
