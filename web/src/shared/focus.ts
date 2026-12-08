import { useEffect, useRef } from 'react'

/** Puts keyboard and screen-reader focus on a heading when a step or state appears, so people know it changed. */
export function useFocusOnMount<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  useEffect(() => ref.current?.focus({ preventScroll: true }), [])
  return ref
}
