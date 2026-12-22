import { expect, it } from 'vitest'

import type { ClientPlan, PlanRoutine } from '../coach/plansApi'
import type { Exercise, Routine } from './api'
import { nextOccurrence, openSlot, weekCompletion, type MyProgram } from './myProgram'
import { asProgrammed } from './programStart'

const set = (kg: string) => ({ set_type: 'working' as const, reps_min: 8, reps_max: 10, weight_kg: kg, duration_seconds: null, distance_m: null, rpe: null })
const squat = { id: 'squat', name: 'Squat', aliases: '', equipment: 'barbell', measurement: 'weight_reps', load_mode: 'total', muscle: 'legs', instructions: '', is_custom: false } as Exercise
const routine = (id: string): Routine => ({ id, name: id, notes: '', exercises: [{ exercise: squat, rest_seconds: 90, notes: '', sets: [set('100.00')] }], created_at: '', updated_at: '' })
const prescribed = (id: string, kg: string): PlanRoutine => ({ id, name: id, notes: '', exercises: [{ exercise_id: 'squat', name: 'Squat', measurement: 'weight_reps', load_mode: 'total', unilateral: false, rest_seconds: 90, notes: '', sets: [set(kg)] }] }) as unknown as PlanRoutine
const coachPlan = (done: number[]): ClientPlan => ({ id: 'p', today: null, current_version_id: 'v', versions: [{
  id: 'v', state: 'current', sequential: true, week: 2,
  days: [{ weekday: 0, routine: prescribed('A', '120.00') }, { weekday: 2, routine: prescribed('B', '80.00') }],
  week_slots: [{ weekday: 0, index: 2, done: done.includes(0) }, { weekday: 2, index: 3, done: done.includes(2) }],
}] }) as unknown as ClientPlan
const own: MyProgram = {
  name: 'P', starts_on: '2026-12-14',
  weeks: [{ days: [{ weekday: 0, routine_id: 'A' }, { weekday: 2, routine_id: 'B' }], changes: [] },
    { days: [{ weekday: 0, routine_id: 'A' }, { weekday: 2, routine_id: 'B' }], changes: [{ exercise_id: 'squat', scope: 'onward', reps: 0, weight_kg: '20.00', sets: 0, seconds: 0 }] }],
  next_slot: { program_id: 'x', starts_on: '2026-12-14', week: 2, weekday: 0, cycle: 0, routine_id: 'A' }, done_weekdays: [],
}
const kg = (r: Routine) => r.exercises[0].sets[0].weight_kg

it("starts a coach's workout with this week's numbers and its exact place, in any order", () => {
  const a = asProgrammed(routine('A'), coachPlan([]), null)
  expect([kg(a.routine), a.routine.assigned_slot, a.planFirst]).toEqual(['120.00', { version_id: 'v', index: 2 }, true])
  const b = asProgrammed(routine('B'), coachPlan([]), null)
  expect([kg(b.routine), b.routine.assigned_slot]).toEqual(['80.00', { version_id: 'v', index: 3 }])
})

it('an extra workout of a day already done keeps the numbers but takes no place', () => {
  const again = asProgrammed(routine('B'), coachPlan([2]), null)
  expect([kg(again.routine), again.routine.assigned_slot]).toEqual(['80.00', undefined])
})

it("starts a workout of one's own program with this week's numbers and place", () => {
  const b = asProgrammed(routine('B'), null, own)
  expect([kg(b.routine), b.routine.personal_slot, b.planFirst]).toEqual(['120.00', { program_id: 'x', starts_on: '2026-12-14', week: 2, weekday: 2, cycle: 0 }, true])
})

it('leaves a workout outside any program as it is', () => {
  expect(asProgrammed(routine('C'), coachPlan([]), own)).toEqual({ routine: routine('C'), planFirst: false })
  expect(asProgrammed(routine('A'), null, null).planFirst).toBe(false)
})

it('knows which days of the week going on now are done', () => {
  const p = { ...own, done_weekdays: [2] }
  expect(weekCompletion(p, 2)).toEqual({ done: 1, total: 2 })
  expect([openSlot(p, 2, 2), openSlot(p, 1, 0), openSlot(p, 2, 0)?.weekday]).toEqual([null, null, 0])
  expect(nextOccurrence(p, 'B')).toEqual({ week: 2, slot: null })
})
