import { useState } from 'react'

/** A person's photo, or their first letter or digit when there is no photo. The name is read by the text beside it. */
const initialOf = (name: string) => name.match(/[\p{L}\p{N}]/u)?.[0].toUpperCase() ?? '?' // a letter or digit, never an emoji or a symbol
const initialsOf = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(initialOf).join('')

export function Avatar({ name, src, size, group = false, className = '' }: { name: string; src?: string | null; size: 24 | 28 | 32 | 34 | 36 | 38 | 40 | 42 | 72 | 80; group?: boolean; className?: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const photo = !group && src && failedSrc !== src ? src : null
  return (
    <span aria-hidden="true" className={`avatar avatar-${size} ${photo ? 'avatar-photo' : 'avatar-letter'} ${group ? 'avatar-group' : ''} ${className}`}>
      {photo ? <img src={photo} alt="" onError={() => setFailedSrc(photo)} /> : group ? initialsOf(name) : initialOf(name)}
    </span>
  )
}
