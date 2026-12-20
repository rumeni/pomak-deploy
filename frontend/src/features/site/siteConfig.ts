import { useCallback, useSyncExternalStore } from 'react'
import { Capacitor } from '@capacitor/core'

/**
 * Where the signed Android app is published (set in the web build's environment). Without it the
 * site offers the browser version and says the Android download is coming.
 */
export const ANDROID_APK_URL: string | null = (import.meta.env.VITE_ANDROID_APK_URL as string | undefined)?.trim() || null

/** The installed app (Android, or the web app on the home screen) opens on login, never on the site. */
export function isInstalledApp(): boolean {
  if (Capacitor.isNativePlatform()) return true
  return typeof window !== 'undefined' && window.matchMedia?.('(display-mode: standalone)').matches === true
}

/**
 * Subscribe to a CSS media query without measuring layout. `serverValue` is what the prerendered
 * landing page was built with (a phone): hydration starts from it, then follows the real screen.
 */
export function useMediaQuery(query: string, serverValue = false): boolean {
  const subscribe = useCallback((onChange: () => void) => {
    const list = typeof window !== 'undefined' ? window.matchMedia?.(query) : undefined
    if (!list) return () => {}
    list.addEventListener('change', onChange)
    return () => list.removeEventListener('change', onChange)
  }, [query])
  const current = () => typeof window !== 'undefined' && window.matchMedia?.(query).matches === true
  return useSyncExternalStore(subscribe, current, () => serverValue)
}

/** True on phone-width screens, where the hero compositions switch to their compact layout. */
export function useNarrow(): boolean {
  return useMediaQuery('(max-width: 639px)', true)
}
