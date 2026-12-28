import { useCallback, useSyncExternalStore } from 'react'

/** Whether a CSS media query matches now, following changes (turning the phone, resizing the window). */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback((listener: () => void) => {
    const media = window.matchMedia?.(query)
    media?.addEventListener?.('change', listener)
    return () => media?.removeEventListener?.('change', listener)
  }, [query])
  return useSyncExternalStore(subscribe, () => window.matchMedia?.(query).matches ?? false, () => false)
}
