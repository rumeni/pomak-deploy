import { formatDecimal, parseDecimal } from '../../lib/format'
import { uuid } from '../../lib/uuid'
import type { Exercise, Routine, SetType } from '../training/api'
import { bothSides, formatDuration, volumeFactor } from '../training/labels'
import { blockOf, moveItem, removeItem } from '../training/supersets'
import { estimated1rm, formatRpe, hasReadiness, parseRpe, weightForTarget, type Readiness } from './rpe'

/** Rezultat jedne serije sa servera (prošli put). */
export interface LoggedSet {
  set_type: SetType
  weight_kg: string | null
  reps: number | null
  duration_seconds: number | null
  distance_m: number | null
  /** How hard the set felt; absent in sets logged before RPE existed. */
  rpe?: string | null
  /** When the set was confirmed; sent back unchanged when a finished workout is corrected. */
  completed_at?: string | null
}

export interface PreviousPerformance {
  session_id: string
  started_at: string
  sets: LoggedSet[]
}

/** Serija tokom treninga. Polja su tekst kako ih je korisnik ukucao; `done` znači potvrđeno. */
export interface ActiveSet {
  key: string
  set_type: SetType
  weight: string
  reps: string
  duration: string
  distance: string
  /** Logged RPE; can be added or changed after the set is confirmed. */
  rpe?: number | null
  target: {
    reps_min: number | null
    reps_max: number | null
    weight_kg: string | null
    rpe?: number | null
    /** Planned time / distance for timed and cardio sets (absent in workouts started before). */
    duration_seconds?: number | null
    distance_m?: number | null
  } | null
  done: boolean
  completedAt: string | null
}

export interface ActiveExercise {
  key: string
  exercise: Exercise
  restSeconds: number
  notes: string
  /** Superset number (training/supersets.ts); missing in workouts started before supersets. */
  superset?: number | null
  sets: ActiveSet[]
}

export interface ActiveWorkout {
  id: string
  routineId: string | null
  name: string
  startedAt: string
  /** Captured when the workout starts; legacy drafts may not have it. */
  utcOffsetMinutes?: number | null
  planSnapshot: Routine | null
  /** Started from a program week: its sets, reps and weights are offered before last time's results. */
  planFirst?: boolean
  /** Preserved when a rejected outbox session is restored for editing. */
  draftFeeling?: number | null
  draftNotes?: string
  recoveredFinishedAt?: string
  /** Pre-workout check-in (sleep, stress, soreness ...); every answer optional. */
  readiness?: Readiness
  /** The check-in step was answered or skipped; the workout itself shows from then on. */
  checkInDone?: boolean
  exercises: ActiveExercise[]
  previous: Record<string, PreviousPerformance>
  rest: { endsAt: string; totalSeconds: number } | null
}

/** Šta treba da se unese da bi serija bila potvrđena; ključ prevoda za grešku. */
export class SetInputError extends Error {}

export function startFromRoutine(routine: Routine, previous: Record<string, PreviousPerformance>, now: Date, planFirst = false): ActiveWorkout {
  return {
    ...(planFirst ? { planFirst } : {}),
    id: uuid(),
    routineId: routine.id,
    name: routine.name,
    startedAt: now.toISOString(),
    utcOffsetMinutes: -now.getTimezoneOffset(),
    planSnapshot: routine,
    previous,
    rest: null,
    exercises: routine.exercises.map((e) => ({
      key: uuid(),
      exercise: e.exercise,
      restSeconds: e.rest_seconds ?? 0,
      notes: e.notes,
      superset: e.superset ?? null,
      sets: e.sets.map((s) => ({
        ...emptyActiveSet(s.set_type),
        target: {
          reps_min: s.reps_min, reps_max: s.reps_max, weight_kg: s.weight_kg, rpe: parseRpe(s.rpe),
          duration_seconds: s.duration_seconds, distance_m: s.distance_m,
        },
      })),
    })),
  }
}

export function startEmpty(name: string, now: Date): ActiveWorkout {
  return { id: uuid(), routineId: null, name, startedAt: now.toISOString(), utcOffsetMinutes: -now.getTimezoneOffset(), planSnapshot: null, previous: {}, rest: null, exercises: [] }
}

export function emptyActiveSet(set_type: SetType = 'working'): ActiveSet {
  return { key: uuid(), set_type, weight: '', reps: '', duration: '', distance: '', rpe: null, target: null, done: false, completedAt: null }
}

/** A saved set as an editable, already confirmed row (restoring or correcting a workout). */
export function loggedToActiveSet(set: LoggedSet): ActiveSet {
  return {
    key: uuid(),
    set_type: set.set_type,
    weight: set.weight_kg === null ? '' : formatDecimal(Number(set.weight_kg)),
    reps: set.reps === null ? '' : String(set.reps),
    duration: set.duration_seconds === null ? '' : formatDuration(set.duration_seconds),
    distance: set.distance_m === null ? '' : formatDecimal(set.distance_m / 1000),
    rpe: parseRpe(set.rpe),
    target: null,
    done: true,
    completedAt: set.completed_at ?? null,
  }
}

export function newActiveExercise(exercise: Exercise): ActiveExercise {
  const isCardio = exercise.measurement === 'duration' || exercise.measurement === 'distance_duration'
  return {
    key: uuid(),
    exercise,
    restSeconds: isCardio ? 0 : 90,
    notes: '',
    superset: null,
    sets: isCardio ? [emptyActiveSet()] : [emptyActiveSet(), emptyActiveSet(), emptyActiveSet()],
  }
}

/**
 * Prošli rezultat za seriju: uparuje se po vrsti serije, pa 1. radna serija dobija 1. radnu
 * seriju prošlog puta, a zagrevanje zagrevanje (i kad je prošli put bilo drugačije zagrevanja).
 */
export function previousSet(workout: ActiveWorkout, item: ActiveExercise, index: number): LoggedSet | null {
  const set = item.sets[index]
  const previous = workout.previous[item.exercise.id]?.sets
  if (!set || !previous) return null
  const nth = item.sets.slice(0, index).filter((s) => s.set_type === set.set_type).length
  return previous.filter((s) => s.set_type === set.set_type)[nth] ?? null
}

/**
 * The planned RPE that applies to a set right now. The plan targets working sets only, so a
 * set switched to a warm-up during the workout drops it (and its RPE-based load).
 */
export function targetRpe(set: ActiveSet | undefined): number | null {
  return set?.set_type === 'working' ? set.target?.rpe ?? null : null
}

/** Best estimated 1RM from last time's working sets (RPE-aware), or null. */
export function previousEstimated1rm(workout: ActiveWorkout, item: ActiveExercise): number | null {
  const sets = workout.previous[item.exercise.id]?.sets ?? []
  let best: number | null = null
  for (const s of sets) {
    if (s.set_type !== 'working' || s.weight_kg === null || s.reps === null) continue
    const e1rm = estimated1rm(Number(s.weight_kg), s.reps, parseRpe(s.rpe))
    if (e1rm !== null && (best === null || e1rm > best)) best = e1rm
  }
  return best
}

/**
 * Load for a set the routine prescribes by intensity (e.g. 5 @ RPE 8), worked out from last
 * time's estimated 1RM - what a coach does with an RPE chart.
 *
 * Returns null only when RPE does not drive this set (no target RPE, or a fixed weight in the
 * plan). Otherwise `reps` are the ones the athlete typed (the planned reps while the field is
 * empty) and `weight` is the load for them. `weight` is null when it cannot be worked out -
 * no history, history with no estimable set (e.g. only 12-rep sets), or reps outside the chart
 * - and the athlete must enter it: last time's load would not match the prescribed effort.
 */
export function rpeTargetWeight(workout: ActiveWorkout, item: ActiveExercise, index: number): { weight: number | null; reps: number } | null {
  const set = item.sets[index]
  const target = set?.target
  const planned = target?.reps_max ?? target?.reps_min ?? null
  const rpe = targetRpe(set)
  if (item.exercise.measurement !== 'weight_reps' || !target || rpe === null || planned === null || target.weight_kg !== null) return null
  const typed = /^\d{1,4}$/.test(set.reps.trim()) ? Number(set.reps.trim()) : null
  const reps = typed !== null && typed > 0 ? typed : planned
  const e1rm = previousEstimated1rm(workout, item)
  const weight = e1rm === null ? null : weightForTarget(e1rm, reps, rpe, item.exercise.load_mode === 'per_side' ? 1 : 2.5)
  return { weight, reps }
}

/**
 * Ponuđena vrednost za prazno polje: prošli rezultat, pa plan iz rutine.
 * Prikazuje se sivo i postaje rezultat tek kad korisnik potvrdi seriju.
 * When the plan sets an RPE target (and no fixed weight), the weight comes from the RPE chart.
 */
export function suggestion(workout: ActiveWorkout, item: ActiveExercise, index: number): Pick<ActiveSet, 'weight' | 'reps' | 'duration' | 'distance'> {
  const prev = previousSet(workout, item, index)
  const target = item.sets[index]?.target
  const fromRpe = rpeTargetWeight(workout, item, index)
  // A prescription wins over last time's numbers when the load is derived from it.
  const planned = {
    weight: target?.weight_kg ?? null, reps: target?.reps_max ?? target?.reps_min ?? null,
    duration: target?.duration_seconds ?? null, distance: target?.distance_m ?? null,
  }
  // Last time first, then the plan (e.g. plank 0:45 from a suggested program); the other way
  // round in a program, where the week's progression is the point.
  const pick = <T,>(last: T | null | undefined, plan: T | null): T | null => (workout.planFirst ? plan ?? last : last ?? plan) ?? null
  const weight = fromRpe ? fromRpe.weight : pick<string | number>(prev?.weight_kg, planned.weight)
  const reps = fromRpe ? fromRpe.reps : pick(prev?.reps, planned.reps)
  const duration = pick(prev?.duration_seconds || null, planned.duration)
  const distance = pick(prev?.distance_m || null, planned.distance)
  return {
    weight: weight === null ? '' : formatDecimal(Number(weight)),
    reps: reps === null ? '' : String(reps),
    duration: duration ? formatDuration(duration) : '',
    distance: distance ? formatDecimal(distance / 1000) : '',
  }
}

/** "60 × 10", "12 pon.", "2,5 km · 15:00" — prošli rezultat za kolonu PROŠLI PUT. With `withRpe`: "60 × 10 @ 8". */
export function describeLogged(set: LoggedSet | null, exercise: Exercise, repsUnit: string, withRpe = false): string {
  if (!set) return '–'
  const rpe = withRpe ? parseRpe(set.rpe) : null
  const text = describeValues(set, exercise, repsUnit)
  return rpe === null || text === '–' ? text : `${text} @ ${formatRpe(rpe)}`
}

function describeValues(set: LoggedSet, exercise: Exercise, repsUnit: string): string {
  const w = set.weight_kg === null ? null : formatDecimal(Number(set.weight_kg))
  // Per side: "60 × 10 + 10", "12 + 12 pon.", "0:30 + 0:30".
  const reps = set.reps === null ? null : bothSides(String(set.reps), exercise)
  switch (exercise.measurement) {
    case 'weight_reps':
    case 'weighted_bodyweight':
    case 'assisted_bodyweight':
      return w !== null && reps !== null ? `${w} × ${reps}` : reps !== null ? `${reps} ${repsUnit}` : '–'
    case 'bodyweight_reps':
      return reps !== null ? `${reps} ${repsUnit}` : '–'
    case 'duration':
      return set.duration_seconds ? bothSides(formatDuration(set.duration_seconds), exercise) : '–'
    case 'distance_duration': {
      const km = set.distance_m ? `${formatDecimal(set.distance_m / 1000)} km` : ''
      const time = set.duration_seconds ? formatDuration(set.duration_seconds) : ''
      return [km, time].filter(Boolean).join(' · ') || '–'
    }
  }
}

function parseReps(text: string): number | null {
  const t = text.trim()
  if (!t) return null
  if (!/^\d{1,4}$/.test(t)) throw new SetInputError('workout.errors.invalidReps')
  const value = Number(t)
  if (value > 1000) throw new SetInputError('workout.errors.invalidReps')
  return value
}

function parseWeight(text: string, confirmedLegacy = false): number | null {
  if (!text.trim()) return null
  const value = parseDecimal(text)
  const decimal = text.trim().match(/^\d+(?:[.,](\d+))?$/)
  const significantDigits = decimal?.[1]?.replace(/0+$/, '') ?? ''
  // Older versions permitted 60.000 on already-confirmed offline sets.
  // Accept only those values which roundtrip exactly at backend precision.
  const precisionValid = confirmedLegacy
    ? !!decimal && significantDigits.length <= 2
    : /^\d+(?:[.,]\d{1,2})?$/.test(text.trim())
  if (value === null || value > 1000 || !precisionValid) {
    throw new SetInputError('workout.errors.invalidWeight')
  }
  return value
}

function parseDistance(text: string): number | null {
  if (!text.trim()) return null
  const km = parseDecimal(text)
  if (km === null || km < 0 || km > 500 || !/^\d+(?:[.,]\d{1,3})?$/.test(text.trim())) {
    throw new SetInputError('workout.errors.invalidWeight')
  }
  const metres = Math.round(km * 1000)
  if (metres < 1) throw new SetInputError('workout.errors.invalidWeight')
  return metres
}

export function parseSeconds(text: string): number | null {
  const t = text.trim()
  if (!t) return null
  if (!/^\d+(:\d{1,2}){0,2}$/.test(t)) throw new SetInputError('workout.errors.invalidDuration')
  const seconds = t.split(':').reduce((total, part) => total * 60 + Number(part), 0)
  if (seconds <= 0 || seconds > 24 * 3600) throw new SetInputError('workout.errors.invalidDuration')
  return seconds
}

/** Vrednosti potvrđene serije u obliku za server; baca SetInputError ako nešto nedostaje. */
export function setResult(set: ActiveSet, exercise: Exercise): LoggedSet {
  const m = exercise.measurement
  const result: LoggedSet = { set_type: set.set_type, weight_kg: null, reps: null, duration_seconds: null, distance_m: null }
  const rpe = parseRpe(set.rpe ?? null)
  if (m === 'duration' || m === 'distance_duration') {
    result.duration_seconds = parseSeconds(set.duration)
    if (m === 'distance_duration') {
      result.distance_m = parseDistance(set.distance)
    }
    if (result.duration_seconds === null && result.distance_m === null) throw new SetInputError('workout.errors.needDuration')
    return result
  }
  result.reps = parseReps(set.reps)
  if (result.reps === null) throw new SetInputError('workout.errors.needReps')
  if (rpe !== null) result.rpe = String(rpe)
  if (m !== 'bodyweight_reps') {
    const weight = parseWeight(set.weight, set.done)
    if (weight === null && m === 'weight_reps') throw new SetInputError('workout.errors.needWeight')
    result.weight_kg = weight === null ? null : String(weight)
  }
  return result
}

/**
 * Potvrđuje seriju. Prazna polja dobijaju ponuđenu vrednost (prošli put / plan): pritisak
 * na ✓ je izričita potvrda baš tih brojeva. Vraća novi trening i pauzu koja počinje.
 */
export function confirmSet(workout: ActiveWorkout, exerciseKey: string, setKey: string, now: Date): ActiveWorkout {
  const item = workout.exercises.find((e) => e.key === exerciseKey)
  const index = item?.sets.findIndex((s) => s.key === setKey) ?? -1
  if (!item || index < 0) return workout
  const suggested = suggestion(workout, item, index)
  const current = item.sets[index]
  const filled: ActiveSet = {
    ...current,
    weight: current.weight || suggested.weight,
    reps: current.reps || suggested.reps,
    duration: current.duration || suggested.duration,
    distance: current.distance || suggested.distance,
  }
  setResult(filled, item.exercise) // baca grešku ako vrednosti nisu ispravne
  const confirmed = { ...filled, done: true, completedAt: now.toISOString() }
  const exercises = workout.exercises.map((e) =>
    e.key === exerciseKey ? { ...e, sets: e.sets.map((s) => (s.key === setKey ? confirmed : s)) } : e,
  )
  const restSeconds = restAfterSet(exercises, exerciseKey, index)
  return {
    ...workout,
    exercises,
    rest: restSeconds > 0 ? { endsAt: new Date(now.getTime() + restSeconds * 1000).toISOString(), totalSeconds: restSeconds } : workout.rest,
  }
}

/** The exercises of the superset an exercise is in (just itself when it is on its own). */
export function supersetOf(exercises: ActiveExercise[], exerciseKey: string): ActiveExercise[] {
  const index = exercises.findIndex((e) => e.key === exerciseKey)
  if (index < 0) return []
  const [start, end] = blockOf(exercises, index)
  return exercises.slice(start, end + 1)
}

/**
 * Rest after confirming the n-th set of an exercise. In a superset the round goes A1 -> A2 (-> A3)
 * without a break, and the rest of the last exercise starts once every exercise of the superset
 * has its n-th set done (or has no n-th set).
 */
export function restAfterSet(exercises: ActiveExercise[], exerciseKey: string, setIndex: number): number {
  const group = supersetOf(exercises, exerciseKey)
  if (group.length <= 1) return group[0]?.restSeconds ?? 0
  const roundDone = group.every((e) => !e.sets[setIndex] || e.sets[setIndex].done)
  return roundDone ? group[group.length - 1].restSeconds : 0
}

/**
 * Where to go after confirming the n-th set in a superset: the next exercise of the round whose
 * n-th set is still open (A1 -> A2 -> A3 -> A1 ...), or null once the round is done or for a
 * single exercise.
 */
export function nextInSuperset(workout: ActiveWorkout, exerciseKey: string, setIndex: number): ActiveExercise | null {
  const group = supersetOf(workout.exercises, exerciseKey)
  if (group.length <= 1) return null
  const at = group.findIndex((e) => e.key === exerciseKey)
  for (let step = 1; step < group.length; step++) {
    const candidate = group[(at + step) % group.length]
    const set = candidate.sets[setIndex]
    if (set && !set.done) return candidate
  }
  return null
}

/** Vraća potvrđenu seriju u nepotvrđenu; upisane vrednosti ostaju za ispravku. */
export function unconfirmSet(workout: ActiveWorkout, exerciseKey: string, setKey: string): ActiveWorkout {
  return updateSet(workout, exerciseKey, setKey, { done: false, completedAt: null })
}

/* ---------- Changing the exercise list during a workout ---------- */

/** Most per-exercise notes the API accepts. */
export const MAX_EXERCISE_NOTES = 300

const isCardio = (e: Exercise) => e.measurement === 'duration' || e.measurement === 'distance_duration'

/** Moves an exercise one place up (-1) or down (+1); out-of-range moves do nothing. Supersets stay whole (see moveItem). */
export function moveExercise(workout: ActiveWorkout, exerciseKey: string, delta: -1 | 1): ActiveWorkout {
  const from = workout.exercises.findIndex((e) => e.key === exerciseKey)
  if (from < 0) return workout
  const exercises = moveItem(workout.exercises, from, delta)
  return exercises === workout.exercises ? workout : { ...workout, exercises }
}

/** Removes an exercise; a superset left with one exercise becomes a single exercise again. */
export function removeExercise(workout: ActiveWorkout, exerciseKey: string): ActiveWorkout {
  const index = workout.exercises.findIndex((e) => e.key === exerciseKey)
  return index < 0 ? workout : { ...workout, exercises: removeItem(workout.exercises, index) }
}

export function setExerciseNotes(workout: ActiveWorkout, exerciseKey: string, notes: string): ActiveWorkout {
  return {
    ...workout,
    exercises: workout.exercises.map((e) => (e.key === exerciseKey ? { ...e, notes: notes.slice(0, MAX_EXERCISE_NOTES) } : e)),
  }
}

/**
 * Swaps the exercise of a card (busy machine, pain, coach's call). Only before any set is
 * confirmed: confirmed sets were done with the old exercise and must stay attributed to it.
 *
 * The plan's reps and RPE carry over when both exercises are counted in reps; a planned
 * weight does not (it belonged to the old exercise). Switching between rep-based and timed
 * work starts from the new exercise's default sets. Rest time and notes stay.
 */
export function replaceExercise(workout: ActiveWorkout, exerciseKey: string, exercise: Exercise): ActiveWorkout {
  const item = workout.exercises.find((e) => e.key === exerciseKey)
  if (!item || item.exercise.id === exercise.id) return workout
  if (item.sets.some((s) => s.done)) throw new SetInputError('workout.errors.replaceDone')
  const sameKind = isCardio(item.exercise) === isCardio(exercise)
  const sets = sameKind
    ? item.sets.map((s) => ({
        ...emptyActiveSet(s.set_type),
        target: s.target && !isCardio(exercise) ? { ...s.target, weight_kg: null } : null,
      }))
    : newActiveExercise(exercise).sets
  const replaced: ActiveExercise = { ...item, exercise, sets }
  return { ...workout, exercises: workout.exercises.map((e) => (e.key === exerciseKey ? replaced : e)) }
}

/**
 * What a swap would throw away, so the athlete can confirm first: sets with typed but not yet
 * confirmed values (weight, reps, time, distance or RPE), and whether the set list itself
 * starts over (switching between rep-based and timed work).
 */
/** A set with something typed in (weight, reps, time, distance or RPE). */
export function hasEnteredValues(s: ActiveSet): boolean {
  return !!(s.weight.trim() || s.reps.trim() || s.duration.trim() || s.distance.trim() || typeof s.rpe === 'number')
}

/** Confirmed sets of the whole workout, warm-ups included (only a display; statistics are separate). */
export function setProgress(workout: ActiveWorkout): { done: number; total: number } {
  let done = 0
  let total = 0
  for (const item of workout.exercises) {
    total += item.sets.length
    done += item.sets.filter((s) => s.done).length
  }
  return { done, total }
}

/** Weight times reps over the confirmed sets (kg), the usual "volume" of a workout. */
export function doneVolume(workout: ActiveWorkout): number {
  const num = (v: string) => Number(v.replace(',', '.'))
  let total = 0
  for (const item of workout.exercises) {
    for (const set of item.sets) {
      if (!set.done || set.set_type === 'warmup') continue
      const kg = num(set.weight)
      const reps = num(set.reps)
      if (Number.isFinite(kg) && Number.isFinite(reps) && kg > 0 && reps > 0) total += kg * reps
    }
  }
  return total
}

/** Sets with typed results that were never confirmed: finishing would not save them. */
export function unconfirmedWithValues(workout: ActiveWorkout): number {
  return workout.exercises.reduce((n, item) => n + item.sets.filter((s) => !s.done && hasEnteredValues(s)).length, 0)
}

export function replacementLoss(item: ActiveExercise, exercise: Exercise): { enteredSets: number; resetsSets: boolean } {
  const entered = hasEnteredValues
  return {
    enteredSets: item.sets.filter((s) => !s.done && entered(s)).length,
    resetsSets: isCardio(item.exercise) !== isCardio(exercise),
  }
}

/**
 * Where each row's grey weight comes from when the plan prescribes RPE: rows whose load was
 * worked out from last time's estimated 1RM, and RPE rows with no load (no estimate, or reps or
 * RPE outside the chart) where the athlete has to type it. Other rows use the ordinary
 * suggestion (last time or a fixed planned weight) and are in neither list, as are rows that
 * already have a weight.
 */
export function rpeLoadRows(workout: ActiveWorkout, item: ActiveExercise): { calculated: number[]; missing: number[]; e1rm: number | null } {
  const calculated: number[] = []
  const missing: number[] = []
  item.sets.forEach((set, i) => {
    // A row with a weight already typed (or confirmed) needs neither a source nor a reminder.
    if (set.done || set.weight.trim()) return
    const load = rpeTargetWeight(workout, item, i)
    if (load) (load.weight !== null ? calculated : missing).push(i)
  })
  return { calculated, missing, e1rm: calculated.length || missing.length ? previousEstimated1rm(workout, item) : null }
}

/** Plan of an exercise for the card header, e.g. working sets "3 × 8–10 @ 8", plus warm-ups. */
export interface PlanSummary {
  warmups: number
  /** Working sets grouped while consecutive sets share the same prescription. */
  groups: { count: number; reps: string | null; weight: string | null; rpe: number | null; time?: string | null; km?: string | null }[]
}

export function planSummary(item: ActiveExercise): PlanSummary | null {
  const planned = item.sets.filter((s) => s.target)
  if (!planned.length) return null
  const groups: PlanSummary['groups'] = []
  for (const s of planned) {
    if (s.set_type !== 'working') continue
    const t = s.target!
    const reps = t.reps_min === null ? null : t.reps_max !== null && t.reps_max !== t.reps_min ? `${t.reps_min}–${t.reps_max}` : String(t.reps_min)
    const weight = t.weight_kg === null ? null : formatDecimal(Number(t.weight_kg))
    const rpe = targetRpe(s)
    const time = t.duration_seconds ? formatDuration(t.duration_seconds) : null
    const km = t.distance_m ? formatDecimal(t.distance_m / 1000) : null
    const last = groups[groups.length - 1]
    if (last && last.reps === reps && last.weight === weight && last.rpe === rpe && (last.time ?? null) === time && (last.km ?? null) === km) last.count += 1
    else groups.push({ count: 1, reps, weight, rpe, ...(time || km ? { time, km } : {}) })
  }
  const warmups = planned.filter((s) => s.set_type === 'warmup').length
  const useful = groups.some((g) => g.reps !== null || g.weight !== null || g.rpe !== null || !!g.time || !!g.km)
  return useful || warmups ? { warmups, groups } : null
}

export function updateSet(workout: ActiveWorkout, exerciseKey: string, setKey: string, patch: Partial<ActiveSet>): ActiveWorkout {
  return {
    ...workout,
    exercises: workout.exercises.map((e) =>
      e.key === exerciseKey ? { ...e, sets: e.sets.map((s) => (s.key === setKey ? { ...s, ...patch } : s)) } : e,
    ),
  }
}

export interface WorkoutSummary {
  durationSeconds: number
  doneSets: number
  exercisesWithSets: number
  volumeKg: number
}

/** Sažetak za kraj treninga. Obim (kg × ponavljanja) računa samo radne serije sa težinom. */
export function summarize(workout: ActiveWorkout, now: Date): WorkoutSummary {
  let doneSets = 0
  let volumeKg = 0
  let exercisesWithSets = 0
  for (const item of workout.exercises) {
    const done = item.sets.filter((s) => s.done)
    if (done.length) exercisesWithSets += 1
    doneSets += done.length
    if (item.exercise.measurement !== 'weight_reps') continue
    const perSide = volumeFactor(item.exercise)
    for (const s of done) {
      if (s.set_type !== 'working') continue
      // Old persisted workouts may contain a now-invalid number. Never crash
      // the finish screen; Save will report an actionable validation error.
      try {
        const r = setResult(s, item.exercise)
        volumeKg += Number(r.weight_kg ?? 0) * (r.reps ?? 0) * perSide
      } catch (error) {
        if (!(error instanceof SetInputError)) throw error
      }
    }
  }
  const durationSeconds = Math.max(0, Math.round((now.getTime() - new Date(workout.startedAt).getTime()) / 1000))
  return { durationSeconds, doneSets, exercisesWithSets, volumeKg: Math.round(volumeKg) }
}

/**
 * A workout may remain open overnight after the last confirmed set. Use that
 * set's timestamp rather than the moment the user reopened "Finish".
 * Bound duration to the API's 24-hour maximum so a stale session cannot
 * be permanently rejected after being moved into the offline outbox.
 */
export function finishTimeForWorkout(workout: ActiveWorkout, openedAt: Date): Date {
  const start = new Date(workout.startedAt).getTime()
  const opened = openedAt.getTime()
  if (!Number.isFinite(start) || !Number.isFinite(opened)) return openedAt
  const maxEnd = start + 24 * 3600 * 1000
  const completed = workout.exercises.flatMap((e) => e.sets)
    .filter((s) => s.done && s.completedAt)
    .map((s) => new Date(s.completedAt!).getTime())
    .filter((timestamp) => Number.isFinite(timestamp) && timestamp >= start && timestamp <= opened)
  const savedEnd = workout.recoveredFinishedAt
    ? new Date(workout.recoveredFinishedAt).getTime() : Number.NaN
  if (Number.isFinite(savedEnd) && savedEnd >= start && savedEnd <= maxEnd) {
    const newlyConfirmed = completed.filter((timestamp) => timestamp > savedEnd)
    return new Date(newlyConfirmed.length ? Math.min(Math.max(...newlyConfirmed), maxEnd) : savedEnd)
  }
  if (opened <= maxEnd) return new Date(Math.max(start, opened))
  const end = completed.length ? Math.max(...completed) : opened
  return new Date(Math.max(start, Math.min(end, maxEnd)))
}

export interface SessionPayload {
  id: string
  routine_id: string | null
  name: string
  started_at: string
  finished_at: string
  plan_snapshot: Routine | null
  feeling: number | null
  notes: string
  /** Omitted when the check-in was skipped (and by older app versions). */
  readiness?: Readiness
  /** This device's clock at the start (minutes east of UTC): the workout counts on that local day. */
  utc_offset_minutes?: number
  exercises: { exercise_id: string; notes: string; superset?: number | null; sets: (LoggedSet & { completed_at: string | null })[] }[]
}

/**
 * API stores snapshots for the historical plan, not the workout's confirmed
 * results (those are separate SetLog rows). A valid routine can contain very
 * long notes/instructions. Keep the original snapshot while exercising, and
 * remove bulky presentation-only fields only if its upload would breach the
 * server's 256 KiB cap.
 *
 * The same converter is used for old, unsent workouts created before this fix.
 */
export const MAX_WORKOUT_SNAPSHOT_BYTES = 256 * 1024

function snapshotBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength
}

/** Trim by Unicode code points, never in the middle of an emoji/surrogate pair. */
function unicodePrefix(text: string, limit: number): string {
  let prefix = ''
  for (const symbol of text) {
    if (limit-- <= 0) break
    const code = symbol.codePointAt(0) ?? 0
    prefix += code >= 0xD800 && code <= 0xDFFF ? String.fromCodePoint(0xFFFD) : symbol
  }
  return prefix
}

export function uploadSafePlanSnapshot(snapshot: Routine | null): Routine | null {
  if (snapshot === null || snapshotBytes(snapshot) <= MAX_WORKOUT_SNAPSHOT_BYTES) return snapshot

  // Preserve exercise identity, targets and ordering. Only human-readable,
  // unbounded text (instructions and routine notes) is abbreviated.
  const compact: Routine = {
    id: snapshot.id,
    ...(snapshot.assigned_slot ? { assigned_slot: snapshot.assigned_slot } : {}),
    name: unicodePrefix(snapshot.name, 100),
    notes: unicodePrefix(snapshot.notes, 8192),
    created_at: snapshot.created_at,
    updated_at: snapshot.updated_at,
    exercises: snapshot.exercises.slice(0, 40).map((item) => ({
      exercise: {
        id: item.exercise.id,
        slug: item.exercise.slug,
        name: unicodePrefix(item.exercise.name, 120),
        aliases: '',
        equipment: item.exercise.equipment,
        measurement: item.exercise.measurement,
        load_mode: item.exercise.load_mode,
        muscle: item.exercise.muscle,
        instructions: '',
        is_custom: item.exercise.is_custom,
      },
      rest_seconds: item.rest_seconds,
      notes: unicodePrefix(item.notes, 300),
      ...(item.superset != null ? { superset: item.superset } : {}),
      sets: item.sets.slice(0, 20).map((set) => ({
        set_type: set.set_type,
        reps_min: set.reps_min,
        reps_max: set.reps_max,
        weight_kg: set.weight_kg,
        duration_seconds: set.duration_seconds,
        distance_m: set.distance_m,
        rpe: set.rpe,
      })),
    })),
  }
  if (snapshotBytes(compact) <= MAX_WORKOUT_SNAPSHOT_BYTES) return compact
  // Defensive fallback for malformed legacy snapshots: logged sets and
  // exercise IDs still travel independently of this optional historical plan.
  return { ...compact, notes: '', exercises: compact.exercises.map((item) => ({
    ...item, notes: '', sets: item.sets,
  })) }
}

export function prepareSessionPayload(payload: SessionPayload): SessionPayload {
  const safe = uploadSafePlanSnapshot(payload.plan_snapshot)
  return safe === payload.plan_snapshot ? payload : { ...payload, plan_snapshot: safe }
}

/** Telo zahteva za server: samo potvrđene serije. */
export function toSessionPayload(workout: ActiveWorkout, finishedAt: Date, feeling: number | null, notes: string): SessionPayload {
  return prepareSessionPayload({
    id: workout.id,
    routine_id: workout.routineId,
    name: workout.name,
    started_at: workout.startedAt,
    finished_at: finishedAt.toISOString(),
    ...(workout.utcOffsetMinutes != null ? { utc_offset_minutes: workout.utcOffsetMinutes } : {}),
    plan_snapshot: workout.planSnapshot,
    feeling,
    notes,
    ...(hasReadiness(workout.readiness) ? { readiness: workout.readiness } : {}),
    exercises: workout.exercises.map((item) => ({
      exercise_id: item.exercise.id,
      notes: item.notes,
      superset: item.superset ?? null,
      sets: item.sets.filter((s) => s.done).map((s) => ({ ...setResult(s, item.exercise), completed_at: s.completedAt })),
    })),
  })
}
