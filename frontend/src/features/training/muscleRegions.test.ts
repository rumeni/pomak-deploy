import { describe, expect, it } from 'vitest'
import { filterRegion, muscleRegions } from './muscleRegions'
import type { Exercise } from './api'

const make = (slug: string | null, muscle: Exercise['muscle'] = 'chest'): Exercise => ({
  id: slug ?? 'custom', slug, muscle, name: 'Exercise', aliases: '', equipment: 'barbell',
  measurement: 'weight_reps', load_mode: 'total', instructions: '', is_custom: slug === null,
})

describe('muscle region filter', () => {
  const upper = make('incline-bench-press')
  const middle = make('bench-press')
  const lower = make('decline-bench-press')
  const custom = make(null)
  const exercises = [upper, middle, lower, custom]
  it('filters by stable slug rather than translated name', () => {
    expect(filterRegion(exercises, 'chest', 'upper')).toEqual([upper])
    expect(filterRegion(exercises, 'chest', 'middle')).toEqual([middle])
    expect(filterRegion(exercises, 'chest', 'lower')).toEqual([lower])
  })
  it('preserves custom exercises in the whole group and leaves the regular picker untouched', () => {
    expect(filterRegion(exercises, 'chest', '')).toBe(exercises)
    expect(filterRegion(exercises, '', '')).toBe(exercises)
    expect(muscleRegions('cardio')).toEqual({})
    expect(muscleRegions('biceps').brachialis).toContain('hammer-curl')
  })
  it('does not confuse stale data from a different muscle group', () => {
    expect(filterRegion([make('incline-bench-press', 'back')], 'chest', 'upper')).toEqual([])
    expect(filterRegion(undefined, 'chest', 'upper')).toBeUndefined()
  })
})
