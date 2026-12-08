import { useSyncExternalStore } from 'react'

/** Live result of a media query (false where matchMedia does not exist, as in tests). */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = typeof matchMedia === 'function' ? matchMedia(query) : null
      m?.addEventListener('change', cb)
      return () => m?.removeEventListener('change', cb)
    },
    () => (typeof matchMedia === 'function' ? matchMedia(query).matches : false),
  )
}
/** The wide layout: rail, list and chat side by side. Same breakpoint as the sign-in card. */
export const useWide = () => useMedia('(min-width: 760px)')
