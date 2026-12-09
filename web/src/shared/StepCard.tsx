import { useState, type ReactNode } from 'react'
import { APP_NAME } from '../app-name'
import { lastInputWasKeyboard } from './inputMode'

/** The card of one sign-in or setup step. On phones it slides up, unless the step was reached from the keyboard. */
export function StepCard({ className = '', children }: { className?: string; children: ReactNode }) {
  const [still] = useState(lastInputWasKeyboard)
  return (
    <main className={`card ${className}${still ? ' card--still' : ''}`}>
      <div className="brand">{APP_NAME}</div>
      {children}
    </main>
  )
}
