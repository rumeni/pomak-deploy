import { useCallback, useSyncExternalStore } from 'react'
import { isCoachId } from './publicProfile'

/** Coaches picked for comparison: at most three, kept per account on this device. */
export const MAX_COMPARED = 3
const EVENT = 'pomak:compare'
const key = (userId: string) => `pomak.compare.${userId}`

export function readCompared(userId: string | undefined): string[] {
  if (!userId) return []
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key(userId)) ?? '[]')
    return Array.isArray(parsed) ? [...new Set(parsed.filter((id): id is string => typeof id === 'string' && isCoachId(id)).map((id) => id.toLowerCase()))].slice(0, MAX_COMPARED) : []
  } catch {
    return []
  }
}

export function writeCompared(userId: string, ids: string[]): void {
  try { localStorage.setItem(key(userId), JSON.stringify([...new Set(ids.filter(isCoachId).map((id) => id.toLowerCase()))].slice(0, MAX_COMPARED))) } catch { /* only for this visit */ }
  window.dispatchEvent(new Event(EVENT))
}

/** Adds or removes a coach; false when the list is already full. */
export function toggleCompared(userId: string, id: string): boolean {
  if (!isCoachId(id)) return false
  id = id.toLowerCase()
  const ids = readCompared(userId)
  if (ids.includes(id)) { writeCompared(userId, ids.filter((x) => x !== id)); return true }
  if (ids.length >= MAX_COMPARED) return false
  writeCompared(userId, [...ids, id])
  return true
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange)
  window.addEventListener('storage', onChange)
  return () => { window.removeEventListener(EVENT, onChange); window.removeEventListener('storage', onChange) }
}

export function useCompared(userId: string | undefined): string[] {
  const snapshot = useSyncExternalStore(subscribe, useCallback(() => { try { return userId ? localStorage.getItem(key(userId)) ?? '' : '' } catch { return '' } }, [userId]))
  // The raw string is the snapshot (stable between renders); parse it here.
  return snapshot ? readCompared(userId) : []
}
