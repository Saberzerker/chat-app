// Inline SVG icons from the designs (2px stroke on a 24px grid), colored by currentColor.
export function GithubIcon() {
  return (
    <svg aria-hidden="true" fill="currentColor" height="18" viewBox="0 0 24 24" width="18">
      <path d="M12 2a10 10 0 0 0-3.2 19.5c.5.1.7-.2.7-.5v-1.7c-2.8.6-3.4-1.2-3.4-1.2-.5-1.2-1.1-1.5-1.1-1.5-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.5 2.4 1.1 2.9.8.1-.7.4-1.1.6-1.3-2.2-.3-4.6-1.1-4.6-5 0-1.1.4-2 1-2.7-.1-.3-.4-1.3.1-2.7 0 0 .8-.3 2.8 1a9.6 9.6 0 0 1 5 0c1.9-1.3 2.8-1 2.8-1 .5 1.4.2 2.4.1 2.7.6.7 1 1.6 1 2.7 0 3.9-2.3 4.7-4.6 5 .4.3.7.9.7 1.9v2.8c0 .3.2.6.7.5A10 10 0 0 0 12 2z" />
    </svg>
  )
}

export function Spinner({ size = 18 }: { size?: number }) {
  return (
    <svg aria-hidden="true" className="spin" fill="none" height={size} stroke="currentColor" strokeLinecap="round" strokeWidth="2.4" viewBox="0 0 24 24" width={size}>
      <path d="M12 3a9 9 0 1 0 9 9" />
    </svg>
  )
}

export function AlertIcon() {
  return (
    <svg aria-hidden="true" className="icon-stroke-danger" fill="none" height="18" strokeLinecap="round" strokeWidth="2" viewBox="0 0 24 24" width="18">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5v5.5M12 16.5v.1" />
    </svg>
  )
}

export function ServerIcon() {
  return (
    <svg aria-hidden="true" fill="none" height="26" stroke="currentColor" strokeLinecap="round" strokeWidth="2" viewBox="0 0 24 24" width="26">
      <rect height="6" rx="2" width="16" x="4" y="4" />
      <rect height="6" rx="2" width="16" x="4" y="14" />
      <path d="M8 7h.01M8 17h.01" />
    </svg>
  )
}
