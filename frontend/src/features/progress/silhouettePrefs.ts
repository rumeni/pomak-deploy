import { useCallback, useSyncExternalStore } from 'react'

/** The body outline is shown only after the person asks for it, per account on this device. */
const key = (userId: string) => `pomak.silhouette.${userId}`
const EVENT = 'pomak:silhouette'

export function silhouetteOn(userId: string | undefined): boolean {
  if (!userId) return false
  try { return localStorage.getItem(key(userId)) === 'on' } catch { return false }
}

export function setSilhouette(userId: string, on: boolean): void {
  try { if (on) localStorage.setItem(key(userId), 'on'); else localStorage.removeItem(key(userId)) } catch { /* only this visit */ }
  window.dispatchEvent(new Event(EVENT))
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange)
  window.addEventListener('storage', onChange)
  return () => { window.removeEventListener(EVENT, onChange); window.removeEventListener('storage', onChange) }
}

export function useSilhouetteOn(userId: string | undefined): boolean {
  return useSyncExternalStore(subscribe, useCallback(() => silhouetteOn(userId), [userId]))
}
