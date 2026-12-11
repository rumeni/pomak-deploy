import { formatDuration } from '../training/labels'
import { parseSeconds, updateSet, type ActiveWorkout, type ActiveExercise, type ActiveSet } from './model'

export const MAX_TIMER_SECONDS = 24 * 3600

export function supportsExerciseTimer(item: ActiveExercise): boolean {
  return item.exercise.measurement === 'duration' || item.exercise.measurement === 'distance_duration'
}

/** Explicit typed time wins, then the prescribed target, then the last result.
 * null means a stopwatch; undefined means an invalid typed value.
 */
export function timerTarget(set: ActiveSet, previousSeconds?: number | null): number | null | undefined {
  try {
    if (set.duration.trim()) return parseSeconds(set.duration)
    const seconds = set.target?.duration_seconds ?? previousSeconds ?? null
    return seconds !== null && Number.isInteger(seconds) && seconds > 0 && seconds <= MAX_TIMER_SECONDS ? seconds : null
  } catch {
    return undefined
  }
}

export type ExerciseTimerSelection = {
  ownerId: string
  workoutId: string
  exerciseKey: string
  exerciseId: string
  setKey: string
  initialDuration: string
  setType: ActiveSet['set_type']
  target: number | null
  startedAt: number
}

export function timerSet(workout: ActiveWorkout | undefined, selection: ExerciseTimerSelection): ActiveSet | undefined {
  if (workout?.id !== selection.workoutId) return undefined
  const item = workout.exercises.find((e) => e.key === selection.exerciseKey)
  if (!item || item.exercise.id !== selection.exerciseId || !supportsExerciseTimer(item)) return undefined
  const set = item.sets.find((s) => s.key === selection.setKey)
  return set && !set.done && set.duration === selection.initialDuration && set.set_type === selection.setType ? set : undefined
}

/** Persist only the measured duration, never a confirmed result or a rest timer. */
export function applyExerciseTime(workout: ActiveWorkout, selection: ExerciseTimerSelection, seconds: number): ActiveWorkout {
  if (!timerSet(workout, selection) || !Number.isInteger(seconds) || seconds < 1 || seconds > (selection.target ?? MAX_TIMER_SECONDS)) return workout
  return updateSet(workout, selection.exerciseKey, selection.setKey, { duration: formatDuration(seconds) })
}

export type ExerciseClock = { accumulatedMs: number; runningSince: number | null }

/** Screen-owned timer state, independent of the exercise card's React lifetime. */
export type RunningExerciseTimer = ExerciseTimerSelection & { clock: ExerciseClock }

export function startExerciseTimer(selection: ExerciseTimerSelection): RunningExerciseTimer {
  return { ...selection, clock: { accumulatedMs: 0, runningSince: selection.startedAt } }
}

export function toggleExerciseClock(timer: RunningExerciseTimer, now: number): RunningExerciseTimer {
  const limit = timer.target ?? MAX_TIMER_SECONDS
  if (elapsedMs(timer.clock, now, limit) >= limit * 1000) return timer
  const clock = timer.clock.runningSince === null ? resumeClock(timer.clock, now) : pauseClock(timer.clock, now, limit)
  return { ...timer, clock }
}
export function elapsedMs(clock: ExerciseClock, now: number, limitSeconds: number): number {
  const running = clock.runningSince === null ? 0 : Math.max(0, now - clock.runningSince)
  return Math.min(limitSeconds * 1000, Math.max(0, clock.accumulatedMs + running))
}
export function pauseClock(clock: ExerciseClock, now: number, limitSeconds: number): ExerciseClock {
  return { accumulatedMs: elapsedMs(clock, now, limitSeconds), runningSince: null }
}
export function resumeClock(clock: ExerciseClock, now: number): ExerciseClock {
  return clock.runningSince === null ? { ...clock, runningSince: now } : clock
}
