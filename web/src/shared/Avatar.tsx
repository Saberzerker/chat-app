/** A person's avatar: their first letter or digit (avatars are initials for now). The name is read by the text beside it. A group gets the first letters of its first two words, in a rounded square. */
const initialOf = (name: string) => name.match(/[\p{L}\p{N}]/u)?.[0].toUpperCase() ?? '?' // a letter or digit, never an emoji or a symbol
const initialsOf = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(initialOf).join('')

export function Avatar({ name, size, group = false, className = '' }: { name: string; size: 24 | 28 | 32 | 34 | 36 | 38 | 40 | 42 | 72 | 80; group?: boolean; className?: string }) {
  return (
    <span aria-hidden="true" className={`avatar avatar-${size} avatar-letter ${group ? 'avatar-group' : ''} ${className}`}>
      {group ? initialsOf(name) : initialOf(name)}
    </span>
  )
}
