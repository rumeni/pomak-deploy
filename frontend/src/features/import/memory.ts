import { plain, words } from './words'

/** What the person confirmed before, kept on this device: the same words mean the same next time. */
export interface Memory {
  /** Written name → what it is. */
  names: Record<string, string>
  /** Food and unit ("id|kriska") → grams of one. */
  grams: Record<string, number>
}

const key = (ownerId: string, kind: string) => `pomak.import.${kind}.${ownerId}`
const MAX = 500

export function loadMemory(ownerId: string, kind: 'training' | 'nutrition'): Memory {
  try {
    const value = JSON.parse(localStorage.getItem(key(ownerId, kind)) ?? '{}') as Partial<Memory>
    return { names: value.names ?? {}, grams: value.grams ?? {} }
  } catch { return { names: {}, grams: {} } }
}

export function saveMemory(ownerId: string, kind: 'training' | 'nutrition', add: Memory): void {
  const old = loadMemory(ownerId, kind)
  const last = <T,>(record: Record<string, T>) => Object.fromEntries(Object.entries(record).slice(-MAX))
  // The newest at the end, so that the oldest are forgotten first.
  const join = <T,>(a: Record<string, T>, b: Record<string, T>) => last({ ...Object.fromEntries(Object.entries(a).filter(([k]) => !(k in b))), ...b })
  try { localStorage.setItem(key(ownerId, kind), JSON.stringify({ names: join(old.names, add.names), grams: join(old.grams, add.grams) })) } catch { /* private mode */ }
}

/** The same for "piletina" and "100 g piletine". */
export const nameKey = (name: string): string => words(name).join(' ') || plain(name)
