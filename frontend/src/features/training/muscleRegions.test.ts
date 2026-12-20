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
  it('returns the dedicated shrug and all upright-row variants under trapezius without removing the latter from delts', () => {
    const shrugs = ['shrug', 'barbell-shrug'].map(slug => make(slug, 'back'))
    const rows = ['upright-row', 'dumbbell-upright-row', 'cable-upright-row'].map(slug => ({
      ...make(slug, 'shoulders'),
      kal_categories: [
        { muscle: 'shoulders' as const, focus: 'side_delts', joint: 'compound' },
        { muscle: 'back' as const, focus: 'back_thickness', joint: 'compound' },
      ],
    }))
    const exercises = [...shrugs, ...rows, make('barbell-row', 'back'), make('lateral-raise', 'shoulders')]
    expect(filterRegion(exercises, 'back', 'traps')).toEqual([...shrugs, ...rows])
    expect(filterRegion(exercises, 'shoulders', 'sideDelt')).toEqual([...rows, exercises.at(-1)])
  })
  it('keeps the existing triceps exercise emphasis mappings', () => {
    const long = make('skull-crusher', 'triceps')
    const lateralMedial = make('rope-pushdown', 'triceps')
    expect(filterRegion([long, lateralMedial], 'triceps', 'overhead')).toEqual([long])
    expect(filterRegion([long, lateralMedial], 'triceps', 'pressing')).toEqual([lateralMedial])
  })
  it('does not confuse stale data from a different muscle group', () => {
    expect(filterRegion([make('incline-bench-press', 'back')], 'chest', 'upper')).toEqual([])
    expect(filterRegion(undefined, 'chest', 'upper')).toBeUndefined()
  })
})
