/** A person's avatar: their first letter (avatars are initials for now). The name is read by the text beside it. */
const initialOf = (name: string) => Array.from(name.trim())[0]?.toUpperCase() ?? '?'

export function Avatar({ name, size, className = '' }: { name: string; size: 32 | 34 | 36 | 38 | 42 | 72; className?: string }) {
  return (
    <span aria-hidden="true" className={`avatar avatar-${size} avatar-letter ${className}`}>
      {initialOf(name)}
    </span>
  )
}
