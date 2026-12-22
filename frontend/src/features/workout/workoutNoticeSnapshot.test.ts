import { describe, expect, it } from 'vitest'
import type { TFunction } from 'i18next'
import type { Exercise } from '../training/api'
import { emptyActiveSet, startEmpty, type ActiveExercise } from './model'
import { workoutNoticeSnapshot } from './workoutNoticeSnapshot'

const t = ((key: string, values?: Record<string, unknown>) => {
  if (key === 'workout.noticeSet') return `Set ${values?.current}/${values?.total}`
  if (key === 'workout.noticeProgress') return `${values?.exercisesDone}/${values?.exercisesTotal} · ${values?.done}/${values?.total}`
  return key
}) as TFunction
const workout = startEmpty('Test', new Date('2026-12-22T12:00:00Z'))
function exercise(name: string, done = false, superset?: number): ActiveExercise {
  return { key: name, exercise: { id: name, name, measurement: 'weight_reps' } as Exercise,
    notes: '', restSeconds: 90, superset, sets: [
      { ...emptyActiveSet(), weight: '60', reps: '10', done },
      { ...emptyActiveSet(), target: { weight_kg: '65', reps_min: 8, reps_max: 8 } },
    ] }
}

describe('platform-neutral workout notification snapshot', () => {
  it('uses the planned next set, including suggested values and confirmed set progress', () => {
    const result = workoutNoticeSnapshot({ ...workout, exercises: [exercise('Bench', true)] }, t)
    expect(result).toMatchObject({ exercise: 'Bench', setDetail: 'Set 2/2 · 65 kg × 8', doneSets: 1, totalSets: 2, progressLabel: '0/1 · 1/2' })
  })
  it('follows superset rounds', () => {
    const result = workoutNoticeSnapshot({ ...workout, exercises: [exercise('Bench', true, 1), exercise('Row', false, 1)] }, t)
    expect(result).toMatchObject({ exercise: 'Row', setDetail: 'Set 1/2 · 60 kg × 10', doneSets: 1, totalSets: 4 })
  })
  it('does not invent metrics for a timed set, an empty workout or a completed workout', () => {
    const plank = exercise('Plank')
    plank.exercise = { ...plank.exercise, measurement: 'duration' }
    plank.sets = [{ ...emptyActiveSet(), duration: '0:45' }]
    expect(workoutNoticeSnapshot({ ...workout, exercises: [plank] }, t).setDetail).toBe('Set 1/1 · 0:45')
    expect(workoutNoticeSnapshot(workout, t)).toMatchObject({ exercise: 'workout.noExercises', setDetail: '', doneSets: 0, totalSets: 0 })
    plank.sets[0].done = true
    expect(workoutNoticeSnapshot({ ...workout, exercises: [plank] }, t)).toMatchObject({ exercise: 'workout.noticeNoPendingSets', setDetail: '', doneSets: 1, totalSets: 1 })
  })
})
