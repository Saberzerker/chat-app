import { fireEvent, render } from '@testing-library/react'
import { expect, test } from 'vitest'
import { Avatar } from './Avatar'
import { Handle } from './Handle'

const photo = 'https://avatars.githubusercontent.com/u/1'

test('shows the photo, and the first letter once the photo fails to load', () => {
  const { container } = render(<Avatar name="Alice Chen" src={photo} size={40} />)
  expect(container.querySelector('img')?.getAttribute('src')).toBe(photo)
  fireEvent.error(container.querySelector('img')!)
  expect(container.querySelector('img')).toBeNull()
  expect(container.textContent).toBe('A')
})

test('no photo, or a group, shows letters', () => {
  const { container } = render(<><Avatar name="Bob" src={null} size={40} /><Avatar name="Team One" src={photo} size={40} group /></>)
  expect(container.querySelector('img')).toBeNull()
  expect(container.textContent).toBe('BTO')
})

test('a demo account shows no username; a GitHub user shows theirs', () => {
  const { container } = render(
    <>
      <Handle user={{ username: 'sb-0123456789abcdef0123456789abcdef-a', demo: false }} className="x" />
      <Handle user={{ username: 'alice', demo: true }} className="x" />
      <Handle user={{ username: 'octo-cat' }} className="x" />
    </>,
  )
  expect(container.textContent).toBe('octo-cat')
})
