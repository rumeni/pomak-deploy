import { Capacitor } from '@capacitor/core'
import { Share } from '@capacitor/share'

/** The public web app: the Android app runs on https://localhost, which nobody else can open. */
export function webOrigin(): string {
  if (!Capacitor.isNativePlatform()) return window.location.origin
  return (import.meta.env.VITE_WEB_URL as string | undefined) ?? 'https://pomak-web.vercel.app'
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Older WebViews: the selection way.
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand?.('copy') ?? false
    area.remove()
    return ok
  }
}

/** Whether the system share sheet exists here (Android app, or a browser that has one). */
export function canShareNatively(): boolean {
  return Capacitor.isNativePlatform() || typeof navigator.share === 'function'
}

/** The system share sheet. 'cancelled' when the person closed it; 'unsupported' without one. */
export async function shareNatively(data: { title: string; text: string; url: string; dialogTitle?: string }): Promise<'shared' | 'cancelled' | 'unsupported'> {
  try {
    if (Capacitor.isNativePlatform()) {
      await Share.share({ title: data.title, text: data.text, url: data.url, dialogTitle: data.dialogTitle })
      return 'shared'
    }
    if (typeof navigator.share === 'function') {
      await navigator.share({ title: data.title, text: data.text, url: data.url })
      return 'shared'
    }
    return 'unsupported'
  } catch (error) {
    // Closing the share sheet is not an error.
    if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled'
    if (error instanceof Error && /cancel/i.test(error.message)) return 'cancelled'
    return 'unsupported'
  }
}
