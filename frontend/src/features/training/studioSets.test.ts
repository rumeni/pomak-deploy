import { describe, expect, it } from 'vitest'
import { emptySet, MAX_ROUTINE_SETS } from './draft'
import { commonWorkingTarget, resizeSharedSets, updateSharedTarget } from './studioSets'

describe('Training Studio shared targets', () => {
  it('sets a rep range and weight once for every identical working set', () => {
    const initial = [emptySet(), emptySet(), emptySet()]
    const result = updateSharedTarget(initial, { reps: '8-10', weight: '62,5' })
    expect(result.map(s => s.reps)).toEqual(['8-10', '8-10', '8-10'])
    expect(result.map(s => s.key)).toEqual(initial.map(s => s.key))
    expect(initial[0].reps).toBe('')
  })
  it('copies precise timed targets and produces unique keys when resizing', () => {
    const initial = [{ ...emptySet(), duration: '40' }]
    const result = resizeSharedSets(initial, 3)
    expect(result.map(s => s.duration)).toEqual(['40', '40', '40'])
    expect(new Set(result.map(s => s.key)).size).toBe(3)
    expect(resizeSharedSets(result, 1)).toEqual(initial)
    expect(resizeSharedSets(result, MAX_ROUTINE_SETS + 1)).toBe(result)
    expect(resizeSharedSets(result, 0)).toBe(result)
  })
  it('never flattens distinct sets or warm-ups', () => {
    for (const sets of [[{ ...emptySet(), reps: '8' }, { ...emptySet(), reps: '10' }], [emptySet('warmup'), emptySet()], [{ ...emptySet(), rpe: '8' }, emptySet()]]) {
      expect(commonWorkingTarget(sets)).toBeNull()
      expect(updateSharedTarget(sets, { reps: '12' })).toBe(sets)
      expect(resizeSharedSets(sets, 4)).toBe(sets)
    }
  })
})
