import type { ReactNode } from 'react'
import { APP_NAME } from '../app-name'

/** The card for the sign-in steps. On desktop it floats over neutral blurred shapes (sharper at each step); on phones it is the whole page. */
export function Shell({ step, roomy = false, children }: { step: 'language' | 'signin'; roomy?: boolean; children: ReactNode }) {
  return (
    <div className="stage">
      <div className="backdrop" data-step={step} aria-hidden="true">
        <div className="backdrop-art">
          <span className="bd bd-rail" />
          <span className="bd bd-list" />
          <i className="bd bd-row" />
          <i className="bd bd-row" />
          <i className="bd bd-row" />
          <i className="bd bd-row" />
          <span className="bd bd-dot" />
        </div>
      </div>
      <main className={roomy ? 'card card--roomy' : 'card'}>
        <div className="brand">{APP_NAME}</div>
        {children}
      </main>
    </div>
  )
}
