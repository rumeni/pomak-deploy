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
