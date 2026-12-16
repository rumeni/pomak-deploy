import type { Routine } from '../training/api'
import type { PlanRoutine } from './plansApi'

/** Keep exercise metadata from the client's copy, but train the exact frozen prescription. */
export function assignedRoutine(source: Routine | undefined, prescription: PlanRoutine): Routine | null {
  if (!source || source.id !== prescription.id || !prescription.exercises.length ||
      source.exercises.length !== prescription.exercises.length ||
      prescription.exercises.some((e, i) => source.exercises[i].exercise.id !== e.exercise_id ||
        source.exercises[i].exercise.measurement !== e.measurement ||
        (e.load_mode != null && source.exercises[i].exercise.load_mode !== e.load_mode) ||
        (e.unilateral != null && !!source.exercises[i].exercise.unilateral !== e.unilateral))) return null
  // A legacy snapshot never recorded the original load mode. Do not guess the units.
  if (needsLoadMode(prescription)) return null
  return { ...source, name: prescription.name, notes: prescription.notes ?? source.notes,
    exercises: prescription.exercises.map((e, i) => ({ ...source.exercises[i], rest_seconds: e.rest_seconds,
      notes: e.notes, superset: e.superset ?? null, sets: e.sets })) }
}

export function needsLoadMode(prescription: PlanRoutine) {
  return prescription.exercises.some((e) => e.load_mode == null && e.sets.some((s) => s.weight_kg != null && Number(s.weight_kg) !== 0))
}

