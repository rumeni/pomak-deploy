import { formatDecimal } from '../../lib/format'
import type { Exercise, RoutinePayload, RoutineSet } from '../training/api'
import type { Memory } from './memory'
import { nameKey } from './memory'
import type { ReadExercise, ReadWorkout } from './parseTraining'
import { confidence, type Catalog, type Confidence } from './words'

/** A written exercise name and what it was recognised as; the same name is the same everywhere in the document. */
export interface FoundExercise { key: string; name: string; level: Confidence; best: Exercise | null; options: Exercise[]; times: number }

export function findExercises(workouts: ReadWorkout[], list: Catalog<Exercise>, byId: Map<string, Exercise>, memory: Memory): FoundExercise[] {
  const found = new Map<string, FoundExercise>()
  for (const item of workouts.flatMap((w) => w.exercises)) {
    const key = nameKey(item.name)
    const before = found.get(key)
    if (before) { before.times++; continue }
    const known = byId.get(memory.names[key] ?? '')
    const matches = list.find(item.name)
    const level = known ? 'sure' : confidence(matches)
    // Words without sets that are no exercise either: a note in the document.
    if (item.sets === null && level !== 'sure') continue
    found.set(key, { key, name: item.name, level, best: known ?? (level === 'none' ? null : matches[0].item), options: matches.map((m) => m.item), times: 1 })
  }
  return [...found.values()]
}

const DEFAULT_SETS = 3
const MAX_SETS = 20
export const MAX_EXERCISES = 40

function plannedSets(read: ReadExercise, exercise: Exercise): RoutineSet[] {
  const timed = exercise.measurement === 'duration' || exercise.measurement === 'distance_duration'
  const weighted = !timed && exercise.measurement !== 'bodyweight_reps'
  const set: RoutineSet = {
    set_type: 'working', reps_min: timed ? null : read.reps?.[0] ?? null, reps_max: timed ? null : read.reps?.[1] ?? null,
    weight_kg: weighted && read.weight !== null && read.weight <= 1000 ? read.weight.toFixed(2) : null,
    duration_seconds: timed ? read.seconds : null, distance_m: null,
    rpe: read.rpe !== null && read.rpe >= 1 && read.rpe <= 10 ? (Math.round(read.rpe * 2) / 2).toFixed(1) : null,
  }
  return Array.from({ length: Math.min(MAX_SETS, read.sets || DEFAULT_SETS) }, () => ({ ...set }))
}

/** What of a written exercise cannot be saved as written (or is not written and is filled in). */
export type Lost = 'setsMissing' | 'setsCapped' | 'reps' | 'weight' | 'rpe' | 'rest'

/** Said for every exercise whose written values do not all make it into the workout, so none is lost unseen. */
export function lostIn(read: ReadExercise, exercise: Exercise): Lost[] {
  const timed = exercise.measurement === 'duration' || exercise.measurement === 'distance_duration'
  const lost: Lost[] = []
  if (read.sets === null) lost.push('setsMissing')
  else if (read.sets > MAX_SETS) lost.push('setsCapped')
  if (timed && read.reps !== null) lost.push('reps')
  // A load on an exercise without one is kept as a note, and said apart (bodyweightLoad).
  if (read.weight !== null && (timed || (exercise.measurement !== 'bodyweight_reps' && read.weight > 1000))) lost.push('weight')
  if (read.rpe !== null && (read.rpe < 1 || read.rpe > 10)) lost.push('rpe')
  if (read.rest !== null && read.rest > 1800) lost.push('rest')
  return lost
}

/**
 * The workout as it is saved. `chosen`: the exercise of each written name, null when it is left out.
 * `written`: with the words of the document (a circuit, a tempo) in its notes; a program written out
 * week by week keeps them for their week instead.
 */
export function toRoutine(id: string, name: string, workout: ReadWorkout, chosen: (key: string) => Exercise | null, notes: { toFailure: string; seconds: (n: number) => string }, written = true): RoutinePayload {
  return {
    id, name: name.slice(0, 100), notes: written ? workout.notes.join('\n') : '',
    exercises: workout.exercises.flatMap((read) => {
      const exercise = chosen(nameKey(read.name))
      if (!exercise) return []
      const sets = plannedSets(read, exercise)
      const note = read.toFailure ? notes.toFailure : read.seconds && sets[0].duration_seconds === null ? notes.seconds(read.seconds) : ''
      return [{ exercise_id: exercise.id, rest_seconds: read.rest !== null && read.rest <= 1800 ? read.rest : null, notes: [note, ...(written ? read.notes : [])].filter(Boolean).join(' · ').slice(0, 300), sets }]
    }).slice(0, MAX_EXERCISES),
  }
}

/** "4 × 6–10 · 80 kg @ 8", as it was read. */
export function readText(read: ReadExercise, units: { kg: string; toFailure: string; sets: string }): string {
  const amount = read.toFailure ? units.toFailure : read.seconds ? `${read.seconds} s` : read.reps ? (read.reps[0] === read.reps[1] ? `${read.reps[0]}` : `${read.reps[0]}–${read.reps[1]}`) : ''
  return [read.sets === null ? `${DEFAULT_SETS} ${units.sets}` : amount ? `${read.sets} × ${amount}` : `${read.sets} ${units.sets}`,
    read.weight !== null ? `${formatDecimal(read.weight)} ${units.kg}` : '', read.rpe !== null ? `RPE ${formatDecimal(read.rpe)}` : ''].filter(Boolean).join(' · ')
}
