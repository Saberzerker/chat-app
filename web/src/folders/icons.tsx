const Svg = ({ size = 18, children }: { size?: number; children: React.ReactNode }) => (
  <svg aria-hidden="true" fill="none" height={size} stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24" width={size}>
    {children}
  </svg>
)
export const PlusIcon = ({ size }: { size?: number }) => (
  <Svg size={size}>
    <path d="M12 5v14M5 12h14" />
  </Svg>
)
export const MoreIcon = () => (
  <Svg>
    <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="3" />
  </Svg>
)
export const ArchiveIcon = () => (
  <Svg size={19}>
    <path d="M3 5h18v4H3z" />
    <path d="M5 9v10h14V9M10 13h4" />
  </Svg>
)
export const CheckIcon = ({ size = 14 }: { size?: number }) => (
  <svg aria-hidden="true" fill="none" height={size} stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" viewBox="0 0 24 24" width={size}>
    <path d="M5 12l4 4 10-10" />
  </svg>
)
