import { formatDecimal } from '../../lib/format'
import type { Weekday } from '../coach/plansApi'
import type { Routine, RoutineExercise, RoutineSet } from './api'
import { bothSides, formatDuration } from './labels'

/**
 * The athlete's own program without React. A week holds its days (which routine) and what
 * changes from it on; the workout of a week is worked out here from the routine plus every
 * change that applies, so nothing has to be retyped from week to week.
 */

export const MAX_PROGRAM_WEEKS = 52
const MAX_SETS = 20
const round = (value: number) => Math.round(value * 100) / 100

/** `once`: that week only. `onward`: it stays. `weekly`: added again every week from then on. */
export type ChangeScope = 'once' | 'onward' | 'weekly'
export const SCOPES: ChangeScope[] = ['onward', 'weekly', 'once']

export interface ProgramChange {
  /** null: every exercise of the week. */
  exercise_id: string | null
  /** Only in this workout of the program (missing or null: in every one). */
  routine_id?: string | null
  /** Only the exercise's Nth appearance in that workout (missing or null: every one). */
  occurrence?: number | null
  scope: ChangeScope
  reps: number
  weight_kg: string
  sets: number
  seconds: number
  /** Missing on changes from before RPE could change. */
  rpe?: string
}

export interface ProgramDay { weekday: Weekday; routine_id: string }
/**
 * Words for one week, as written (tempo, reps in reserve, a circuit, a deload). Neither workout nor
 * exercise: the whole week; a workout: that workout; an exercise: that exercise (in that workout,
 * at that appearance). Never added up and never carried to another week.
 */
export interface ProgramNote { routine_id: string | null; exercise_id: string | null; occurrence: number | null; text: string }
export interface ProgramWeek { days: ProgramDay[]; changes: ProgramChange[]; notes?: ProgramNote[] }

/** As sent to the server: every week says its notes, so the server knows this app keeps them. */
export const withNotes = (weeks: ProgramWeek[]): ProgramWeek[] => weeks.map((w) => ({ ...w, notes: w.notes ?? [] }))

/** Where an exercise is: in which workout, and its Nth appearance there. */
export interface Place { routineId?: string; occurrence?: number }

/** Whether a change or note is about this exercise at this place (its empty parts: about every one). */
export function concerns(item: Pick<ProgramChange, 'exercise_id' | 'routine_id' | 'occurrence'>, exerciseId: string | null, place: Place): boolean {
  if (item.exercise_id !== null && item.exercise_id !== exerciseId) return false
  if (item.routine_id && item.routine_id !== place.routineId) return false
  return !item.occurrence || item.occurrence === place.occurrence
}

export interface MyProgram {
  name: string
  /** History boundary and legacy API field; never a calendar schedule. */
  starts_on: string
  weeks: ProgramWeek[]
  /** Missing until the program is saved for the first time. */
  revision?: string | null
  /** Server-derived next completion slot; missing on older servers. */
  next_slot?: (NonNullable<Routine['personal_slot']> & { routine_id: string }) | null
  /** The days already done of the training week `next_slot` is in: its workouts count in any order. */
  done_weekdays?: number[]
  skipped_weeks?: Record<string, number>
}

/** A program to start from: week 1 with the days of the athlete's schedule, if there is one. */
export function newProgram(name: string, today: string, days: ProgramDay[] = []): MyProgram {
  return { name, starts_on: today, weeks: [{ days, changes: [] }] }
}

/** The active training week is resolved from completed workouts, not the calendar. */
export function programStatus(program: MyProgram): { state: 'running' | 'repeating'; week: number } {
  const slot = program.next_slot
  return slot ? { state: slot.cycle ? 'repeating' : 'running', week: slot.week } : { state: 'running', week: 1 }
}

/** Whether a day of the training week going on now is done (older servers only tell what is next). */
const isDone = (program: MyProgram, weekday: number) => (program.done_weekdays ? program.done_weekdays.includes(weekday) : weekday < (program.next_slot?.weekday ?? 0))

/** The place of a day of the training week going on now that is still to be done, or null. */
export function openSlot(program: MyProgram, week: number, weekday: number): Routine['personal_slot'] | null {
  const next = program.next_slot
  if (!next || next.week !== week || isDone(program, weekday)) return null
  return { program_id: next.program_id, starts_on: next.starts_on, week, weekday, cycle: next.cycle }
}

/** Where a workout is in the training week going on now: its first day still to be done, or (all done) just the week. */
export function nextOccurrence(program: MyProgram, routineId: string): { week: number; slot: Routine['personal_slot'] | null } | null {
  const week = program.next_slot?.week
  const days = week ? program.weeks[week - 1]?.days.filter((d) => d.routine_id === routineId) ?? [] : []
  if (!week || !days.length) return null
  const open = days.find((d) => !isDone(program, d.weekday))
  return { week, slot: open ? openSlot(program, week, open.weekday) : null }
}

/** Completed occurrences in this training week; unused slots never count. */
export function weekCompletion(program: MyProgram, week: number): { done: number; total: number } {
  const days = program.weeks[week - 1].days
  const slot = program.next_slot
  const done = program.skipped_weeks?.[week] ?? (!slot ? 0 : week < slot.week ? days.length : week === slot.week
    ? days.filter((d) => isDone(program, d.weekday)).length : 0)
  return { done, total: days.length }
}

export type Field = 'reps' | 'weight' | 'sets' | 'seconds' | 'rpe'
type Totals = Record<Field, number>
const NOTHING: Totals = { reps: 0, weight: 0, sets: 0, seconds: 0, rpe: 0 }
const amounts = (c: ProgramChange): Totals => ({ reps: c.reps, weight: Number(c.weight_kg), sets: c.sets, seconds: c.seconds, rpe: Number(c.rpe ?? 0) })
const FIELDS = Object.keys(NOTHING) as Field[]
const isNothing = (t: Totals) => FIELDS.every((f) => !t[f])

/**
 * Everything that has changed for an exercise by week `week`, added up. `own`: without changes of
 * every exercise. `place`: the workout and appearance; a change for another one does not count.
 */
export function changeTotals(weeks: ProgramWeek[], week: number, exerciseId: string, own = false, place: Place = {}): Totals {
  const total = { ...NOTHING }
  weeks.slice(0, week).forEach(({ changes }, index) => {
    const from = index + 1
    for (const c of changes) {
      // A change of every exercise can still be for one workout only.
      if (c.exercise_id === null ? own || !concerns(c, null, place) : !concerns(c, exerciseId, place)) continue
      if (c.scope === 'once' && from !== week) continue
      const times = c.scope === 'weekly' ? week - from + 1 : 1
      const amount = amounts(c)
      for (const f of FIELDS) total[f] = round(total[f] + amount[f] * times)
    }
  })
  return total
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

/** The most one change can add or take away, as on the server. */
export const CHANGE_LIMITS: Totals = { reps: 1000, weight: 1000, sets: MAX_SETS, seconds: 21_600, rpe: 10 }
const LIMITS: Record<Field, [number, number]> = { reps: [1, 1000], weight: [0, 1000], sets: [1, MAX_SETS], seconds: [1, 86_400], rpe: [1, 10] }

/**
 * An exercise with what has changed. Warm-ups stay as they are. A value the plan leaves open has
 * nothing to add to, but a change made for this very exercise (`own`) sets it.
 */
function changedExercise(item: RoutineExercise, t: Totals, own: Totals): RoutineExercise {
  if (isNothing(t)) return item
  const change = (field: Field) => {
    const open = plannedRange(item, field) === null && own[field] > 0 ? own[field] : null
    return (value: number | null) => {
      const next = value === null ? open : value + t[field]
      return next === null ? null : clamp(round(next), ...LIMITS[field])
    }
  }
  const [reps, weight, seconds, rpe] = [change('reps'), change('weight'), change('seconds'), change('rpe')]
  const number = (value: string | null | undefined) => (value === null || value === undefined ? null : Number(value))
  let sets: RoutineSet[] = item.sets.map((s) => (s.set_type !== 'working' ? s : {
    ...s,
    reps_min: reps(s.reps_min),
    reps_max: reps(s.reps_max),
    weight_kg: weight(number(s.weight_kg))?.toFixed(2) ?? null,
    duration_seconds: seconds(s.duration_seconds),
    rpe: rpe(number(s.rpe))?.toFixed(1) ?? null,
  }))
  const working = sets.filter((s) => s.set_type === 'working')
  if (t.sets > 0 && working.length) {
    const last = working[working.length - 1]
    sets = [...sets, ...Array.from({ length: Math.min(t.sets, MAX_SETS - sets.length) }, () => ({ ...last }))]
  } else if (t.sets < 0) {
    let drop = Math.min(-t.sets, working.length - 1)
    sets = [...sets].reverse().filter((s) => s.set_type !== 'working' || drop-- <= 0).reverse()
  }
  return { ...item, sets }
}

/** The places of a routine's exercises: the routine, and each exercise's appearance there (1, 2 ...). */
export function placesIn(routine: Pick<Routine, 'id' | 'exercises'>): Place[] {
  const seen = new Map<string, number>()
  return routine.exercises.map((item) => {
    const occurrence = (seen.get(item.exercise.id) ?? 0) + 1
    seen.set(item.exercise.id, occurrence)
    return { routineId: routine.id, occurrence }
  })
}

const joined = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join('\n')

/** The routine as it is trained in week `week` of the program, with that week's notes. */
export function routineInWeek(routine: Routine, weeks: ProgramWeek[], week: number): Routine {
  const notes = weeks[week - 1]?.notes ?? []
  const places = placesIn(routine)
  const exercises = routine.exercises.map((item, i) => {
    const place = places[i]
    const changed = changedExercise(item, changeTotals(weeks, week, item.exercise.id, false, place), changeTotals(weeks, week, item.exercise.id, true, place))
    const own = notes.filter((n) => n.exercise_id !== null && concerns(n, item.exercise.id, place)).map((n) => n.text)
    return own.length ? { ...changed, notes: joined(changed.notes, ...own) } : changed
  })
  const day = notes.filter((n) => n.exercise_id === null && (!n.routine_id || n.routine_id === routine.id)).map((n) => n.text)
  return { ...routine, exercises, ...(day.length ? { notes: joined(routine.notes, ...day) } : {}) }
}

/** The server's next completed-workout-based occurrence, with its own prescription. */
export function programToday(program: MyProgram | null | undefined, routines: Routine[] | undefined): { week: number; routine: Routine | null } | undefined {
  if (!program?.next_slot || !routines) return undefined
  const slot = program.next_slot
  const { routine_id, ...personal_slot } = slot
  const routine = routines.find((r) => r.id === routine_id)
  return { week: slot.week, routine: routine ? { ...routineInWeek(routine, program.weeks, slot.week), personal_slot } : null }
}

/* ---------- Editing: each returns a new program ---------- */

const replaceWeek = (program: MyProgram, week: number, change: (w: ProgramWeek) => ProgramWeek): MyProgram => ({
  ...program, weeks: program.weeks.map((w, i) => (i === week - 1 ? change(w) : w)),
})

/** Append a training week without shifting the program's history boundary. */
export function addWeek(program: MyProgram, copy: boolean): MyProgram {
  const last = program.weeks[program.weeks.length - 1]
  return { ...program, weeks: [...program.weeks, { days: copy ? last.days.map((d) => ({ ...d })) : [], changes: [] }] }
}

/** Later weeks move up; the week that becomes the first is the starting plan, without changes. */
/**
 * Without the changes and notes of a workout that is no longer on any day of the program: taking a
 * workout off its last day takes its week-by-week numbers and words with it.
 */
export function withoutOrphans(program: MyProgram): MyProgram {
  const onDays = new Set(program.weeks.flatMap((w) => w.days.map((d) => d.routine_id)))
  const kept = <T extends { routine_id?: string | null }>(items: T[]) => items.filter((item) => !item.routine_id || onDays.has(item.routine_id))
  return { ...program, weeks: program.weeks.map((w) => ({ ...w, changes: kept(w.changes), ...(w.notes ? { notes: kept(w.notes) } : {}) })) }
}

export function removeWeek(program: MyProgram, week: number): MyProgram {
  const weeks = program.weeks.filter((_w, i) => i !== week - 1)
  return withoutOrphans({ ...program, weeks: weeks.map((w, i) => (i === 0 ? { ...w, changes: [] } : w)) })
}

/** Puts a routine on a day (null: a rest day). */
export function setDay(program: MyProgram, week: number, weekday: Weekday, routineId: string | null): MyProgram {
  return withoutOrphans(replaceWeek(program, week, (w) => ({
    ...w,
    days: [...w.days.filter((d) => d.weekday !== weekday), ...(routineId ? [{ weekday, routine_id: routineId }] : [])]
      .sort((a, b) => a.weekday - b.weekday),
  })))
}

/** Adds a change to a week, or replaces (`index`) or removes (`change` null) one. */
export function setChange(program: MyProgram, week: number, change: ProgramChange | null, index?: number): MyProgram {
  return replaceWeek(program, week, (w) => ({
    ...w,
    changes: index === undefined
      ? change ? [...w.changes, change] : w.changes
      : w.changes.flatMap((c, i) => (i === index ? (change ? [change] : []) : [c])),
  }))
}

/* ---------- The table of a week's numbers: they are typed as they should be, stored as what changes ---------- */

/** What the working sets of an exercise have now: one number, or from-to when they differ. null: left open. */
export function plannedRange(item: RoutineExercise, field: Field): { low: number; high: number } | null {
  const working = item.sets.filter((s) => s.set_type === 'working')
  if (field === 'sets') return { low: working.length, high: working.length }
  const key = { weight: 'weight_kg', seconds: 'duration_seconds', rpe: 'rpe' } as const
  const values = working.flatMap((s) => (field === 'reps' ? [s.reps_min, s.reps_max] : [s[key[field]]]))
    .flatMap((v) => (v === null || v === undefined ? [] : [Number(v)]))
  return values.length ? { low: Math.min(...values), high: Math.max(...values) } : null
}

/** What can change for an exercise, in the order of the table. */
export function changeableFields({ measurement }: RoutineExercise['exercise']): Field[] {
  if (measurement === 'duration' || measurement === 'distance_duration') return ['seconds', 'sets', 'rpe']
  return measurement === 'bodyweight_reps' ? ['reps', 'sets', 'rpe'] : ['reps', 'weight', 'sets', 'rpe']
}

export const STEPS: Record<Field, number> = { reps: 1, weight: 0.5, sets: 1, seconds: 5, rpe: 1 }
/** Where a value that was left open starts; RPE means something only for a hard set. */
const OPEN_START: Partial<Record<Field, number>> = { rpe: 6 }

/** The value after one tap on + (`by` 1) or −; null when it cannot go further that way. */
export function stepped(item: RoutineExercise, field: Field, by: 1 | -1): number | null {
  const now = plannedRange(item, field)
  if (now === null) return by > 0 ? OPEN_START[field] ?? STEPS[field] : null
  const [min, max] = LIMITS[field]
  if (by > 0 ? now.high >= max || (field === 'sets' && item.sets.length >= MAX_SETS) : now.low <= min) return null
  return clamp(round(now.low + by * STEPS[field]), min, max)
}

/** New numbers for one exercise of the week, by field: how much they differ from what the week has now. */
export type WeekEdits = Record<string, Partial<Record<Field, number>>>

/** Sets the (lowest) value of an exercise in week `week`. `item` is the exercise as in the starting plan. */
export function editValue(program: MyProgram, week: number, item: RoutineExercise, edits: WeekEdits, field: Field, value: number, place: Place = {}): WeekEdits {
  const id = item.exercise.id
  const start = plannedRange(item, field)
  const [min, max] = LIMITS[field]
  const precise = field === 'weight' ? round(value) : field === 'rpe' ? Math.round(value * 2) / 2 : Math.round(value)
  const already = changeTotals(program.weeks, week, id, start === null, place)[field]
  return { ...edits, [id]: { ...edits[id], [field]: round(clamp(precise, min, max) - (start?.low ?? 0) - already) } }
}

/** The program with the edits as changes of week `week`, joined with what that week already changes. */
export function applyEdits(program: MyProgram, week: number, edits: WeekEdits, scope: ChangeScope): MyProgram {
  return replaceWeek(program, week, (w) => {
    const changes = [...w.changes]
    for (const [exerciseId, edit] of Object.entries(edits)) {
      if (FIELDS.every((f) => !edit[f])) continue
      const index = changes.findIndex((c) => c.exercise_id === exerciseId && c.scope === scope && !c.routine_id && !c.occurrence)
      const total = index < 0 ? { ...NOTHING } : amounts(changes[index])
      for (const f of FIELDS) total[f] = clamp(round(total[f] + (edit[f] ?? 0)), -CHANGE_LIMITS[f], CHANGE_LIMITS[f])
      const change: ProgramChange = {
        exercise_id: exerciseId, scope, reps: total.reps, weight_kg: total.weight.toFixed(2), sets: total.sets, seconds: total.seconds, rpe: total.rpe.toFixed(1),
      }
      changes.splice(index < 0 ? changes.length : index, index < 0 ? 0 : 1, ...(isNothing(total) ? [] : [change]))
    }
    return { ...w, changes }
  })
}

/** The exercises trained in a week, each once, in the order of the days. */
export function weekExercises(week: ProgramWeek, routines: Routine[]): RoutineExercise[] {
  const seen = new Map<string, RoutineExercise>()
  for (const day of week.days) {
    for (const item of routines.find((r) => r.id === day.routine_id)?.exercises ?? []) {
      if (!seen.has(item.exercise.id)) seen.set(item.exercise.id, item)
    }
  }
  return [...seen.values()]
}

/** Spreads a suggested program over week 1: 3 days Mon/Wed/Fri, 4 with a break in the middle, 6 in a row. */
export function spreadOverWeek(routineIds: string[], daysPerWeek: number): ProgramDay[] {
  const patterns: Record<number, Weekday[]> = { 1: [0], 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 3, 4], 6: [0, 1, 2, 3, 4, 5], 7: [0, 1, 2, 3, 4, 5, 6] }
  const weekdays = patterns[clamp(Math.round(daysPerWeek), 1, 7)]
  return routineIds.length ? weekdays.map((weekday, i) => ({ weekday, routine_id: routineIds[i % routineIds.length] })) : []
}

/* ---------- Texts ---------- */

type Units = { reps: string; sets: string; kg: string; seconds: string; rpe: string }

/** "3 × 8–10 · 50 kg @ 7,5"; sets that differ are listed one after another. */
export function describeSets(item: RoutineExercise, units: Pick<Units, 'kg'>): string {
  const groups: { text: string; count: number }[] = []
  for (const s of item.sets.filter((x) => x.set_type === 'working')) {
    const range = s.reps_min === null ? (s.reps_max === null ? null : String(s.reps_max))
      : s.reps_max === null || s.reps_max === s.reps_min ? String(s.reps_min) : `${s.reps_min}–${s.reps_max}`
    const amount = s.duration_seconds !== null ? formatDuration(s.duration_seconds)
      : s.distance_m !== null ? `${formatDecimal(s.distance_m / 1000)} km` : range
    const text = [
      amount === null ? '' : `× ${bothSides(amount, item.exercise)}`,
      s.weight_kg === null ? '' : `· ${formatDecimal(Number(s.weight_kg))} ${units.kg}`,
      s.rpe ? `@ ${formatDecimal(Number(s.rpe))}` : '',
    ].filter(Boolean).join(' ')
    const last = groups[groups.length - 1]
    if (last?.text === text) last.count++
    else groups.push({ text, count: 1 })
  }
  return groups.map((g) => `${g.count} ${g.text}`.trim()).join(', ')
}

const signed = (value: number) => `${value > 0 ? '+' : '−'}${formatDecimal(Math.abs(value))}`

/** "+2 pon. · +2,5 kg" */
export function describeAmounts(change: ProgramChange, units: Units): string {
  const parts: [number, string][] = [[change.sets, units.sets], [change.reps, units.reps], [Number(change.weight_kg), units.kg], [change.seconds, units.seconds], [Number(change.rpe ?? 0), units.rpe]]
  return parts.filter(([value]) => value !== 0).map(([value, unit]) => `${signed(value)} ${unit}`).join(' · ')
}
