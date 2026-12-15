import type { Exercise, RoutinePayload, RoutineSet } from '../training/api'
import { CHANGE_LIMITS, MAX_PROGRAM_WEEKS, spreadOverWeek, type ProgramChange, type ProgramDay, type ProgramNote, type ProgramWeek } from '../training/myProgram'
import type { Weekday } from '../coach/plansApi'
import { nameKey } from './memory'
import type { ReadProgram, ReadWorkout } from './parseTraining'
import { lostIn, MAX_EXERCISES, toRoutine, type Lost } from './resolveTraining'
import { plain } from './words'

/**
 * A program written out week by week, as the app keeps it: week 1's workouts are the routines, and
 * every later week says only what is different from them (changes for that workout and that
 * appearance of an exercise, "once" so nothing adds up twice) and its notes, word for word. A week
 * whose workout has other exercises, or values a change cannot say, gets a routine of its own.
 * Nothing is made up: what the document does not say stays empty, and what is unclear is told.
 */

export type ProgramWarning =
  | { kind: 'missingWeek'; week: number }
  | { kind: 'repeatMissing'; week: number; of: number }
  | { kind: 'repeatWithWorkouts'; week: number; of: number }
  | { kind: 'noWeek'; workout: string }
  | { kind: 'tooManyWeeks'; weeks: number }
  | { kind: 'bodyweightLoad'; exercise: string }
  | { kind: 'noteCut'; week: number }
  | { kind: 'sameDay'; week: number }
  | { kind: 'tooManyWorkouts'; week: number }
  /** A value written for an exercise that its workout cannot keep, or a number of sets not written. */
  | { kind: 'lost'; exercise: string; what: Lost }
  | { kind: 'tooManyExercises'; workout: string }
  /** A line read as no exercise and no note: not saved. */
  | { kind: 'notRead'; text: string }

/** How an exercise of a week differs from the same one the week before. */
export type Difference =
  | { field: 'sets' | 'reps' | 'weight' | 'seconds' | 'rpe'; by: number }
  | { field: 'note'; text: string }
  | { field: 'added' } | { field: 'removed'; name: string }

/** `left`: not saved (no exercise of the app chosen for it). */
export interface PreviewExercise { name: string; read: ReadWorkout['exercises'][number]; notes: string[]; differences: Difference[]; left: boolean }
/** `changedNotes`: its notes that the week before did not have ("4 kruga" after "3 kruga"). */
/** `source`: the workout's place in what was read (a repeated week shows its source's). */
export interface PreviewWorkout { source: number; slot: string; name: string; weekday: Weekday; notes: string[]; changedNotes: string[]; exercises: PreviewExercise[]; removed: string[]; own: boolean }
export interface PreviewWeek { number: number; notes: string[]; repeats: number | null; workouts: PreviewWorkout[] }

export interface BuiltProgram {
  routines: RoutinePayload[]
  weeks: ProgramWeek[]
  preview: PreviewWeek[]
  warnings: ProgramWarning[]
  workouts: number
}

export interface BuildOptions {
  chosen: (key: string) => Exercise | null
  /** A stable ID for a routine with this content, so a repeated save makes it once. */
  idFor: (key: string) => string
  /** "Do otkaza", "30 s" for the routine's own notes, and "Trening 1 · nedelja 11" for a week's own routine. */
  notes: { toFailure: string; seconds: (n: number) => string; ownWeek: (name: string, week: number) => string }
}

const MAX_NOTE = 300
const MAX_DAYS = 7

/** Whether the document is written out week by week (its workouts under "NEDELJA 1", "NEDELJA 2" ...). */
export const isMultiWeek = (program: ReadProgram) => new Set(program.workouts.map((w) => w.week).filter((w) => w !== null)).size > 1
  || program.weeks.some((w) => w.repeats !== null)

/** The same workout in every week: by its name, else by its place among the week's workouts. */
const slotOf = (workout: ReadWorkout, index: number, names: string[]) => {
  const key = plain(workout.name)
  return key && names.filter((n) => n === key).length === 1 ? `name:${key}` : `at:${index}`
}

type Amounts = { sets: number; reps: number; weight: number; seconds: number; rpe: number }

/** What one exercise's planned sets need to become another's: null when a change cannot say it. */
function amountsBetween(base: RoutineSet[], target: RoutineSet[]): Amounts | null {
  const working = (sets: RoutineSet[]) => sets.filter((s) => s.set_type === 'working')
  const [b, t] = [working(base), working(target)]
  if (!b.length || !t.length || base.length - b.length !== target.length - t.length) return null
  // A change moves every working set alike and adds or drops sets at the end, like the last one.
  const delta = (get: (s: RoutineSet) => number | null): number | null => {
    const deltas = t.map((s, i) => {
      const from = get(b[Math.min(i, b.length - 1)]), to = get(s)
      if (from === null) return to === null ? 0 : to > 0 ? Number.NaN : Number.NaN
      return to === null ? Number.NaN : to - from
    })
    const first = deltas[0]
    if (deltas.some((d) => Number.isNaN(d) || Math.abs(d - first) > 1e-9)) {
      // A value the plan leaves open is set by a change of its own: from nothing to the same value in every set.
      const values = t.map(get)
      if (b.every((s) => get(s) === null) && values.every((v) => v !== null && v > 0 && v === values[0])) return values[0]
      return null
    }
    return Math.round(first * 100) / 100
  }
  const num = (v: string | null | undefined) => (v === null || v === undefined ? null : Number(v))
  const reps = delta((s) => s.reps_min), repsMax = delta((s) => s.reps_max)
  const weight = delta((s) => num(s.weight_kg)), seconds = delta((s) => s.duration_seconds), rpe = delta((s) => num(s.rpe))
  if (reps === null || repsMax === null || reps !== repsMax || weight === null || seconds === null || rpe === null) return null
  const amounts = { sets: t.length - b.length, reps, weight, seconds, rpe }
  // A valid absolute value can still need a delta larger than the change API permits.
  // In that case use a separate routine rather than sending an invalid program.
  if ((Object.keys(CHANGE_LIMITS) as (keyof Amounts)[]).some((key) => Math.abs(amounts[key]) > CHANGE_LIMITS[key])) return null
  return amounts
}

const isNothing = (a: Amounts) => !a.sets && !a.reps && !a.weight && !a.seconds && !a.rpe
const sameShape = (a: RoutinePayload, b: RoutinePayload) => a.exercises.length === b.exercises.length
  && a.exercises.every((e, i) => e.exercise_id === b.exercises[i].exercise_id && e.rest_seconds === b.exercises[i].rest_seconds && e.notes === b.exercises[i].notes)

/** Each exercise's appearance in a workout: 1, 2 ... for one that is there more than once, else null. */
const appearances = (routine: RoutinePayload) => {
  const count = new Map<string, number>()
  for (const e of routine.exercises) count.set(e.exercise_id, (count.get(e.exercise_id) ?? 0) + 1)
  const seen = new Map<string, number>()
  return routine.exercises.map((e) => {
    const n = (seen.get(e.exercise_id) ?? 0) + 1
    seen.set(e.exercise_id, n)
    return (count.get(e.exercise_id) ?? 0) > 1 ? n : null
  })
}

function differences(before: ReadWorkout | undefined, now: ReadWorkout, chosen: BuildOptions['chosen']): Map<number, Difference[]> {
  const result = new Map<number, Difference[]>()
  if (!before) return result
  const kept = (w: ReadWorkout) => w.exercises.filter((e) => chosen(nameKey(e.name)))
  const old = kept(before)
  kept(now).forEach((e) => {
    const index = now.exercises.indexOf(e)
    const same = old.filter((o) => nameKey(o.name) === nameKey(e.name))
    const at = kept(now).filter((x) => nameKey(x.name) === nameKey(e.name)).indexOf(e)
    const prior = same[at]
    if (!prior) { result.set(index, [{ field: 'added' }]); return }
    const list: Difference[] = []
    const add = (field: 'sets' | 'reps' | 'weight' | 'seconds' | 'rpe', a: number | null, b: number | null) => {
      if (a !== null && b !== null && a !== b) list.push({ field, by: Math.round((b - a) * 100) / 100 })
    }
    add('sets', prior.sets, e.sets)
    add('reps', prior.reps?.[1] ?? null, e.reps?.[1] ?? null)
    add('weight', prior.weight, e.weight)
    add('seconds', prior.seconds, e.seconds)
    add('rpe', prior.rpe, e.rpe)
    for (const text of e.notes) if (!prior.notes.includes(text)) list.push({ field: 'note', text })
    if (list.length) result.set(index, list)
  })
  return result
}

/**
 * The days of a week's workouts: each on the day the document gives it; one without a day, or on a
 * day already taken (one workout a day), on a free day as a week of that many workouts is spread.
 */
function placeDays(used: { id: string; weekday: number | null }[], sameDay: () => void): ProgramDay[] {
  const taken = new Set<number>()
  const placed: (number | null)[] = used.map((u) => {
    if (u.weekday === null || taken.has(u.weekday)) return null
    taken.add(u.weekday)
    return u.weekday
  })
  if (used.some((u, i) => u.weekday !== null && placed[i] === null)) sameDay()
  const order = [...spreadOverWeek(used.map((u) => u.id), used.length).map((d) => d.weekday), 0, 1, 2, 3, 4, 5, 6]
  return used.map((u, i) => {
    let weekday = placed[i]
    if (weekday === null) { weekday = order.find((d) => !taken.has(d))!; taken.add(weekday) }
    return { weekday: weekday as Weekday, routine_id: u.id }
  })
}

export function buildProgram(read: ReadProgram, options: BuildOptions): BuiltProgram {
  const { chosen, idFor, notes: words } = options
  const warnings: ProgramWarning[] = []
  const numbers = [...read.workouts.map((w) => w.week ?? 0), ...read.weeks.map((w) => w.number)].filter((n) => n > 0)
  let last = Math.max(1, ...numbers)
  if (last > MAX_PROGRAM_WEEKS) { warnings.push({ kind: 'tooManyWeeks', weeks: last }); last = MAX_PROGRAM_WEEKS }
  const info = new Map(read.weeks.map((w) => [w.number, w]))
  const byWeek = new Map<number, ReadWorkout[]>()
  for (const workout of read.workouts) {
    // Before the first "NEDELJA": week 1's, and said so.
    if (workout.week === null) warnings.push({ kind: 'noWeek', workout: workout.name })
    const week = workout.week ?? 1
    if (week <= last) byWeek.set(week, [...(byWeek.get(week) ?? []), workout])
  }
  // "Ponavljanje nedelje 7": that week's workouts and notes, as they are.
  const repeatOf = new Map<number, number>()
  for (let week = 1; week <= last; week++) {
    const of = info.get(week)?.repeats ?? null
    if (of === null) continue
    if (byWeek.get(week)?.length) { warnings.push({ kind: 'repeatWithWorkouts', week, of }); continue }
    let source = of
    while (repeatOf.has(source)) source = repeatOf.get(source)!
    if (!byWeek.get(source)?.length) { warnings.push({ kind: 'repeatMissing', week, of }); continue }
    byWeek.set(week, byWeek.get(source)!)
    repeatOf.set(week, source)
  }
  for (let week = 1; week <= last; week++) if (!byWeek.get(week)?.length && !repeatOf.has(week)) warnings.push({ kind: 'missingWeek', week })

  const notesOf = (week: number) => (repeatOf.has(week) ? info.get(repeatOf.get(week)!)?.notes ?? [] : info.get(week)?.notes ?? [])
  const routines: RoutinePayload[] = []
  const base = new Map<string, { routine: RoutinePayload; read: ReadWorkout }>()
  const previous = new Map<string, ReadWorkout>()
  const weeks: ProgramWeek[] = []
  const preview: PreviewWeek[] = []
  const flagged = new Set<string>()
  // Each warning once: the same exercise is in many weeks.
  const once = (key: string, warning: ProgramWarning) => { if (!flagged.has(key)) { flagged.add(key); warnings.push(warning) } }
  let workouts = 0

  const payload = (workout: ReadWorkout, name: string, key: string) => {
    const body = toRoutine('', name, workout, chosen, words, false)
    const id = idFor(`${key}|${JSON.stringify(body)}`)
    return { ...body, id }
  }

  for (let week = 1; week <= last; week++) {
    // A workout whose every exercise is left out is no workout.
    let list = (byWeek.get(week) ?? []).filter((w) => w.exercises.some((e) => chosen(nameKey(e.name))))
    // One workout a day at most.
    if (list.length > MAX_DAYS) { warnings.push({ kind: 'tooManyWorkouts', week }); list = list.slice(0, MAX_DAYS) }
    const names = list.map((w) => plain(w.name))
    const changes: ProgramChange[] = []
    const notes: ProgramNote[] = []
    const shown: PreviewWorkout[] = []
    const cut = (text: string) => { if (text.length > MAX_NOTE) warnings.push({ kind: 'noteCut', week }); return text.slice(0, MAX_NOTE) }
    for (const text of notesOf(week)) notes.push({ routine_id: null, exercise_id: null, occurrence: null, text: cut(text) })
    const used: { id: string; weekday: number | null }[] = []
    list.forEach((workout, index) => {
      const slot = slotOf(workout, index, names)
      let start = base.get(slot)
      if (!start) {
        start = { routine: payload(workout, workout.name, `${slot}|base`), read: workout }
        base.set(slot, start)
        routines.push(start.routine)
      }
      const target = toRoutine('', workout.name, workout, chosen, words, false)
      let routineId = start.routine.id!
      let own = false
      const found: Amounts[] | null = sameShape(start.routine, target)
        ? target.exercises.map((e, i) => amountsBetween(start!.routine.exercises[i].sets, e.sets)).every(Boolean)
          ? target.exercises.map((e, i) => amountsBetween(start!.routine.exercises[i].sets, e.sets)!) : null
        : null
      if (found === null) {
        // Other exercises, or values no change can say: the week's own workout.
        const mine = payload(workout, words.ownWeek(workout.name, week), `${slot}|week${week}`)
        if (!routines.some((r) => r.id === mine.id)) routines.push(mine)
        routineId = mine.id!
        own = true
      } else {
        const at = appearances(start.routine)
        found.forEach((amounts, i) => {
          if (isNothing(amounts)) return
          changes.push({
            exercise_id: start!.routine.exercises[i].exercise_id, routine_id: routineId, occurrence: at[i], scope: 'once',
            reps: amounts.reps, weight_kg: amounts.weight.toFixed(2), sets: amounts.sets, seconds: amounts.seconds, rpe: amounts.rpe.toFixed(1),
          })
        })
      }
      used.push({ id: routineId, weekday: workout.weekday })
      workouts++
      // Notes of the workout, and of each exercise at its place in the workout used this week.
      for (const text of workout.notes) notes.push({ routine_id: routineId, exercise_id: null, occurrence: null, text: cut(text) })
      const routine = own ? routines.find((r) => r.id === routineId)! : start.routine
      const at = appearances(routine)
      const kept = workout.exercises.filter((e) => chosen(nameKey(e.name)))
      if (kept.length > MAX_EXERCISES) once(`many|${workout.name}`, { kind: 'tooManyExercises', workout: workout.name })
      // A line that is neither an exercise nor a note would be dropped: said instead.
      for (const e of workout.exercises) if (e.sets === null && !chosen(nameKey(e.name))) once(`line|${e.raw}`, { kind: 'notRead', text: e.raw })
      kept.forEach((read, i) => {
        const exercise = chosen(nameKey(read.name))!
        const texts = [...read.notes]
        // A load on an exercise without one (a push-up "50 kg"): kept in words, and said.
        if (read.weight !== null && exercise.measurement === 'bodyweight_reps') {
          texts.push(`${String(read.weight).replace('.', ',')} kg`)
          once(`load|${exercise.id}`, { kind: 'bodyweightLoad', exercise: read.name })
        }
        for (const what of lostIn(read, exercise)) once(`lost|${nameKey(read.name)}|${what}`, { kind: 'lost', exercise: read.name, what })
        for (const text of texts) notes.push({ routine_id: routineId, exercise_id: exercise.id, occurrence: at[i] ?? null, text: cut(text) })
      })
      const diff = differences(previous.get(slot), workout, chosen)
      const before = previous.get(slot)
      const removed = before ? before.exercises.filter((e) => chosen(nameKey(e.name)) && !workout.exercises.some((x) => nameKey(x.name) === nameKey(e.name))).map((e) => e.name) : []
      shown.push({
        source: read.workouts.indexOf(workout), slot, name: workout.name, weekday: 0, notes: workout.notes, own, removed, changedNotes: before ? workout.notes.filter((n) => !before.notes.includes(n)) : [],
        exercises: workout.exercises.map((e, i) => ({ name: e.name, read: e, notes: e.notes, differences: diff.get(i) ?? [], left: !chosen(nameKey(e.name)) })),
      })
      previous.set(slot, workout)
    })
    // The days of the week: as written when every workout has its own, else spread over the week.
    const days = placeDays(used, () => warnings.push({ kind: 'sameDay', week }))
    // One routine twice in a week keeps one day each (the server allows one workout per day).
    shown.forEach((w, i) => { w.weekday = days[i]?.weekday ?? 0 })
    weeks.push({ days: days.sort((a, b) => a.weekday - b.weekday), changes, notes })
    preview.push({ number: week, notes: notesOf(week), repeats: repeatOf.get(week) ?? null, workouts: shown })
  }
  return { routines, weeks, preview, warnings, workouts }
}
