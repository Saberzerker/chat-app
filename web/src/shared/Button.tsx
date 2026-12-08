import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react'
import { Spinner } from './icons'

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant: 'primary' | 'secondary'
  size?: 'lg' | 'md' | 'demo'
  icon?: ReactNode
  /** Busy: shows a spinner, is disabled but stays at full strength (the button that started the wait). */
  busy?: boolean
  ref?: Ref<HTMLButtonElement>
}

export function Button({ variant, size = 'lg', icon, busy = false, className = '', children, disabled, ...rest }: Props) {
  const cls = ['btn', `btn-${variant}`, size === 'lg' ? '' : `btn--${size}`, className].filter(Boolean).join(' ')
  return (
    <button type="button" className={cls} aria-busy={busy || undefined} disabled={disabled || busy} {...rest}>
      {busy ? <Spinner /> : icon}
      {children}
    </button>
  )
}
