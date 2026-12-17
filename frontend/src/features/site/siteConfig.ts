import { useEffect, useState } from 'react'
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

/** True on phone-width screens, where the hero compositions switch to their compact layout. */
export function useNarrow(): boolean {
  const query = '(max-width: 639px)'
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.matchMedia?.(query).matches === true)
  useEffect(() => {
    const list = window.matchMedia?.(query)
    if (!list) return
    const update = () => setNarrow(list.matches)
    list.addEventListener('change', update)
    return () => list.removeEventListener('change', update)
  }, [])
  return narrow
}
