import { describe, expect, it } from 'vitest'
import { applyExerciseTime, elapsedMs, pauseClock, resumeClock, timerTarget, timerSet, startExerciseTimer, toggleExerciseClock, type ExerciseTimerSelection } from './exerciseTimer'
import { emptyActiveSet, startEmpty, type ActiveWorkout, type ActiveExercise } from './model'
import type { Exercise } from '../training/api'

const now = new Date('2026-12-11T10:00:00Z')
function fixture() {
  const set = { ...emptyActiveSet(), key: 'set', target: { reps_min: null, reps_max: null, weight_kg: null, duration_seconds: 40 } }
  const item: ActiveExercise = { key: 'item', exercise: { id: 'plank', measurement: 'duration' } as Exercise, restSeconds: 90, notes: '', sets: [set] }
  const workout: ActiveWorkout = { ...startEmpty('Plank', now), id: 'workout', exercises: [item] }
  const selection: ExerciseTimerSelection = { ownerId: 'owner', workoutId: 'workout', exerciseKey: 'item', exerciseId: 'plank', setKey: 'set', initialDuration: '', setType: 'working', target: 40, startedAt: 0 }
  return { set, item, workout, selection }
}
describe('exercise timer', () => {
  it('prioritizes typed time, then prescribed target, then previous result', () => {
    const { set } = fixture()
    expect(timerTarget(set, 30)).toBe(40)
    expect(timerTarget({ ...set, duration: '0:20' }, 30)).toBe(20)
    expect(timerTarget({ ...set, target: null }, 30)).toBe(30)
    expect(timerTarget({ ...set, target: null })).toBeNull()
    expect(timerTarget({ ...set, duration: 'bad' })).toBeUndefined()
  })
  it('uses timestamps, excludes paused time and caps at the target', () => {
    const started = { accumulatedMs: 0, runningSince: 1000 }
    const paused = pauseClock(started, 11000, 40)
    expect(elapsedMs(paused, 50000, 40)).toBe(10000)
    const resumed = resumeClock(paused, 51000)
    expect(elapsedMs(resumed, 56000, 40)).toBe(15000)
    expect(elapsedMs(resumed, 100000, 40)).toBe(40000)
  })
  it('retains paused time through exercise reordering and removal of an earlier card', () => {
    const { workout, item, selection } = fixture()
    const other = { ...item, key: 'other' }
    const paused = toggleExerciseClock(startExerciseTimer(selection), 10000)
    const reordered = { ...workout, exercises: [other, item] }
    expect(timerSet(reordered, paused)).toBe(item.sets[0])
    expect(timerSet(workout, paused)).toBe(item.sets[0])
    expect(paused.clock.runningSince).toBeNull()
    expect(elapsedMs(paused.clock, 50000, 40)).toBe(10000)
    const resumed = toggleExerciseClock(paused, 50000)
    expect(elapsedMs(resumed.clock, 55000, 40)).toBe(15000)
    expect(applyExerciseTime(reordered, resumed, 15).exercises[1].sets[0].duration).toBe('0:15')
  })
  it('fills only the time of the intended set without confirming or starting rest', () => {
    const { workout, selection } = fixture()
    const next = applyExerciseTime(workout, selection, 17)
    expect(next.exercises[0].sets[0]).toMatchObject({ duration: '0:17', done: false, completedAt: null })
    expect(next.rest).toBeNull()
    expect(applyExerciseTime(workout, selection, 41)).toBe(workout)
    expect(applyExerciseTime(workout, selection, 0)).toBe(workout)
    expect(applyExerciseTime(next, selection, 18)).toBe(next)
  })
  it('rejects removed, confirmed, replaced and different-workout targets', () => {
    const { workout, item, set, selection } = fixture()
    expect(timerSet({ ...workout, exercises: [] }, selection)).toBeUndefined()
    expect(timerSet({ ...workout, id: 'other' }, selection)).toBeUndefined()
    expect(timerSet({ ...workout, exercises: [{ ...item, sets: [{ ...set, done: true }] }] }, selection)).toBeUndefined()
    expect(timerSet({ ...workout, exercises: [{ ...item, exercise: { ...item.exercise, id: 'other' } }] }, selection)).toBeUndefined()
  })
})
