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

type IconProps = { size?: number; strokeWidth?: number }
const Svg = ({ size = 20, strokeWidth = 2, children }: IconProps & { children: React.ReactNode }) => (
  <svg aria-hidden="true" fill="none" height={size} stroke="currentColor" strokeLinecap="round" strokeWidth={strokeWidth} viewBox="0 0 24 24" width={size}>
    {children}
  </svg>
)
export const ChatIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 5h16v11H9l-5 4z" />
  </Svg>
)
export const RepoIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="6" cy="6" r="2.5" />
    <circle cx="6" cy="18" r="2.5" />
    <circle cx="18" cy="12" r="2.5" />
    <path d="M6 8.5v7M8.5 6h4a3 3 0 0 1 3 3v.5" />
  </Svg>
)
export const SearchIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="11" cy="11" r="6" />
    <path d="M20 20l-4.5-4.5" />
  </Svg>
)
export const NoResultsIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="11" cy="11" r="6" />
    <path d="M20 20l-4.5-4.5M9 9l4 4M13 9l-4 4" />
  </Svg>
)
export const LinkIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
    <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
  </Svg>
)
export const GroupIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="9" cy="9" r="3.2" />
    <path d="M3 19c.6-3 3-4.6 6-4.6s5.4 1.6 6 4.6" />
    <path d="M16 6.2a3 3 0 0 1 0 5.6M18 14.6c1.6.6 2.7 2 3 4.4" />
  </Svg>
)
export const CloseIcon = ({ size = 16 }: IconProps) => (
  <Svg size={size} strokeWidth={2.2}>
    <path d="M6 6l12 12M18 6L6 18" />
  </Svg>
)
/** Points to the start side; flipped in right to left. */
export const BackIcon = (p: IconProps) => (
  <span className="mirror-rtl icon-box">
    <Svg {...p}>
      <path d="M15 5l-7 7 7 7" />
    </Svg>
  </span>
)
/** The tick under my message: one for sent, two for delivered, two in the accent color for read. */
export const TickIcon = ({ status, label }: { status: 'sent' | 'delivered' | 'read'; label: string }) => (
  <svg role="img" aria-label={label} className={status === 'read' ? 'icon-stroke-accent' : 'icon-stroke-muted'} fill="none" height="16" width="16" viewBox="0 0 24 24" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d={status === 'sent' ? 'M5 12l4 4 10-10' : 'M2 13l4 4 8-9M10 16l1 1 8-9'} />
  </svg>
)
export const ClockIcon = ({ size = 14 }: IconProps) => (
  <Svg size={size}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </Svg>
)
export const PanelIcon = (p: IconProps) => (
  <Svg {...p}>
    <rect x="4" y="5" width="16" height="14" rx="2" />
    <path d="M14.5 5v14" />
  </Svg>
)
export const PlusIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 5v14M5 12h14" />
  </Svg>
)
export const PhotoIcon = (p: IconProps) => (
  <Svg {...p}>
    <rect height="14" rx="2" width="16" x="4" y="5" />
    <circle cx="9" cy="10" r="1.5" />
    <path d="M4 17l5-4 4 3 3-2 4 3" />
  </Svg>
)
export const FileIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M7 3h8l4 4v14H7z" />
    <path d="M14 3v5h5" />
  </Svg>
)
export const SnippetIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M9 18l-6-6 6-6M15 6l6 6-6 6" />
  </Svg>
)
export const DownloadIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 4v11M7 11l5 5 5-5M5 20h14" />
  </Svg>
)
/** Points to the end side; flipped in right to left. */
export const NextIcon = (p: IconProps) => (
  <span className="mirror-rtl icon-box">
    <Svg {...p}>
      <path d="M9 5l7 7-7 7" />
    </Svg>
  </span>
)
export const ThreadIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6 4v10a4 4 0 0 0 4 4h8M14 14l4 4-4 4" />
  </Svg>
)
export const InfoIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 11v5M12 8v.01" />
  </Svg>
)
export const EditIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" />
  </Svg>
)
export const CopyIcon = (p: IconProps) => (
  <Svg {...p}>
    <rect x="8" y="8" width="12" height="12" rx="2" />
    <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
  </Svg>
)
export const GlobeIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" />
  </Svg>
)
export const TrashIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
  </Svg>
)
export const MoreIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="5" cy="12" r="1.4" fill="currentColor" />
    <circle cx="12" cy="12" r="1.4" fill="currentColor" />
    <circle cx="19" cy="12" r="1.4" fill="currentColor" />
  </Svg>
)
