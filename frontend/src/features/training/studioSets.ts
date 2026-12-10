import { emptySet, MAX_ROUTINE_SETS, type DraftSet } from './draft'

const fields = ['reps', 'weight', 'duration', 'distance', 'rpe'] as const
export type SharedTarget = Pick<DraftSet, typeof fields[number]>

/** Only collapse genuinely identical working sets. Never erase warm-ups or distinct targets. */
export function commonWorkingTarget(sets: DraftSet[]): DraftSet | null {
  const first = sets[0]
  if (!first || sets.some(s => s.set_type !== 'working' || fields.some(f => s[f] !== first[f]))) return null
  return first
}

export function updateSharedTarget(sets: DraftSet[], patch: Partial<SharedTarget>): DraftSet[] {
  if (!commonWorkingTarget(sets)) return sets
  return sets.map(s => ({ ...s, ...patch }))
}

export function resizeSharedSets(sets: DraftSet[], count: number): DraftSet[] {
  const first = commonWorkingTarget(sets)
  if (!first || !Number.isInteger(count) || count < 1 || count > MAX_ROUTINE_SETS) return sets
  if (count <= sets.length) return sets.slice(0, count)
  return [...sets, ...Array.from({ length: count - sets.length }, () => ({ ...first, key: emptySet().key }))]
}
