import { describe, expect, it } from 'vitest'

import type { Exercise, Routine, RoutineSet } from './api'
import {
  addWeek, changeTotals, describeAmounts, describeSets, newProgram, programStatus, programToday, removeWeek, routineInWeek, setChange, setDay,
  spreadOverWeek, weekExercises, type MyProgram, type ProgramChange,
} from './myProgram'

const set = (extra: Partial<RoutineSet> = {}): RoutineSet => ({ set_type: 'working', reps_min: 10, reps_max: 10, weight_kg: '50.00', duration_seconds: null, distance_m: null, rpe: null, ...extra })
const exercise = (id: string, extra: Partial<Exercise> = {}): Exercise => ({ id, name: id, aliases: '', equipment: 'barbell', measurement: 'weight_reps', load_mode: 'total', muscle: 'chest', instructions: '', is_custom: false, ...extra })
const routine = (id: string, items: Routine['exercises']): Routine => ({ id, name: id, notes: '', exercises: items, created_at: '', updated_at: '' })
const item = (id: string, sets: RoutineSet[], extra: Partial<Exercise> = {}) => ({ exercise: exercise(id, extra), rest_seconds: 90, notes: '', sets })
const change = (extra: Partial<ProgramChange>): ProgramChange => ({ exercise_id: 'bench', scope: 'onward', reps: 0, weight_kg: '0.00', sets: 0, seconds: 0, ...extra })
const units = { reps: 'pon.', sets: 'ser.', kg: 'kg', seconds: 's' }

const upper = routine('upper', [item('bench', [set({ set_type: 'warmup', weight_kg: '20.00' }), set(), set(), set()]), item('row', [set({ weight_kg: '40.00' })])])
const program = (...weeks: ProgramChange[][]): MyProgram => ({
  name: 'P', starts_on: '2026-12-14', weeks: weeks.map((changes) => ({ days: [{ weekday: 0, routine_id: 'upper' }], changes })),
})
const bench = (p: MyProgram, week: number) => describeSets(routineInWeek(upper, p.weeks, week).exercises[0], units)

describe('progression through the weeks', () => {
  it('the owner’s example: 3×10 with 50, +2 reps in week 2, −4 reps and +2.5 kg in week 3', () => {
    const p = program([], [change({ reps: 2 })], [change({ reps: -4, weight_kg: '2.50' })])
    expect([1, 2, 3].map((w) => bench(p, w))).toEqual(['3 × 10 · 50 kg', '3 × 12 · 50 kg', '3 × 8 · 52,5 kg'])
    // Only the chosen exercise changes, and the warm-up stays.
    const week3 = routineInWeek(upper, p.weeks, 3)
    expect(describeSets(week3.exercises[1], units)).toBe('1 × 10 · 40 kg')
    expect(week3.exercises[0].sets[0]).toEqual(upper.exercises[0].sets[0])
    // The routine itself is never changed.
    expect(upper.exercises[0].sets[1].reps_min).toBe(10)
  })

  it('only one week, or again every week', () => {
    const p = program([], [change({ scope: 'once', sets: 1 }), change({ scope: 'weekly', weight_kg: '2.50' })], [], [])
    expect([1, 2, 3, 4].map((w) => bench(p, w))).toEqual(['3 × 10 · 50 kg', '4 × 10 · 52,5 kg', '3 × 10 · 55 kg', '3 × 10 · 57,5 kg'])
  })

  it('a change for every exercise, also in ranges, per side and timed', () => {
    const mixed = routine('mixed', [
      item('press', [set({ reps_min: 8, reps_max: 10, weight_kg: null, rpe: '7.5' })]),
      item('lunge', [set({ weight_kg: '12.00' })], { unilateral: true }),
      item('plank', [set({ reps_min: null, reps_max: null, weight_kg: null, duration_seconds: 45 })], { measurement: 'duration' }),
    ])
    const p = program([], [change({ exercise_id: null, reps: 1, weight_kg: '2.00', seconds: 15 })])
    expect(routineInWeek(mixed, p.weeks, 2).exercises.map((e) => describeSets(e, units))).toEqual(['1 × 9–11 @ 7,5', '1 × 11 + 11 · 14 kg', '1 × 1:00'])
  })

  it('never goes below one set, one rep or zero kilograms, nor above 20 sets', () => {
    const down = program([], [change({ reps: -50, weight_kg: '-200.00', sets: -9 })])
    expect(bench(down, 2)).toBe('1 × 1 · 0 kg')
    expect(routineInWeek(upper, down.weeks, 2).exercises[0].sets[0].set_type).toBe('warmup')
    expect(routineInWeek(upper, program([], [change({ sets: 20 })]).weeks, 2).exercises[0].sets).toHaveLength(20)
  })

  it('adds up what applies', () => {
    const p = program([], [change({ reps: 2 }), change({ exercise_id: null, reps: 1 })], [change({ reps: -1 })])
    expect(changeTotals(p.weeks, 3, 'bench').reps).toBe(2)
    expect(changeTotals(p.weeks, 3, 'row').reps).toBe(1)
  })
})

describe('which week it is', () => {
  const p = program([], [change({ reps: 2 })])
  it('before, during and after the program', () => {
    expect(programStatus(p, '2026-12-13')).toEqual({ state: 'upcoming', week: null })
    expect(programStatus(p, '2026-12-14')).toEqual({ state: 'running', week: 1 })
    expect(programStatus(p, '2026-12-20')).toEqual({ state: 'running', week: 1 })
    expect(programStatus(p, '2026-12-21')).toEqual({ state: 'running', week: 2 })
    expect(programStatus(p, '2026-12-28')).toEqual({ state: 'repeating', week: 2 })
  })
  it('today’s workout already has the week’s numbers; another day is a rest day', () => {
    expect(programToday(p, [upper], '2026-12-21')?.routine?.exercises[0].sets[1].reps_min).toBe(12)
    expect(programToday(p, [upper], '2026-12-22')).toEqual({ week: 2, routine: null })
    // The last week repeats, and its numbers stay where they are.
    expect(programToday(p, [upper], '2027-02-01')).toMatchObject({ week: 2, routine: { exercises: [{ sets: [{}, { reps_min: 12 }, {}, {}] }, {}] } })
    expect(programToday(p, [upper], '2026-12-07')).toBeUndefined()
    expect(programToday(null, [upper], '2026-12-21')).toBeUndefined()
    // A program without any workout yet decides nothing.
    expect(programToday({ ...p, weeks: [{ days: [], changes: [] }] }, [upper], '2026-12-14')).toBeUndefined()
  })
  it('a new program starts this week, or next week when it is already the weekend', () => {
    expect(newProgram('P', '2026-12-16').starts_on).toBe('2026-12-14')
    expect(newProgram('P', '2026-12-13').starts_on).toBe('2026-12-14')
  })
})

describe('editing', () => {
  it('adds a copy of the last week without its changes, or an empty one', () => {
    const p = program([], [change({ reps: 2 })])
    expect(addWeek(p, true, '2026-12-21').weeks[2]).toEqual({ days: p.weeks[1].days, changes: [] })
    expect(addWeek(p, false, '2026-12-21').weeks[2]).toEqual({ days: [], changes: [] })
    expect(addWeek(p, true, '2026-12-21').starts_on).toBe(p.starts_on)
  })
  it('a week added while the last one repeats starts next Monday', () => {
    const p = addWeek(program([], []), true, '2027-02-03')
    expect(programStatus(p, '2027-02-03')).toEqual({ state: 'running', week: 2 })
    expect(programStatus(p, '2027-02-08')).toEqual({ state: 'running', week: 3 })
  })
  it('removing the first week makes the next one the starting plan', () => {
    const p = program([], [change({ reps: 2 })], [change({ reps: 3 })])
    expect(removeWeek(p, 1).weeks.map((w) => w.changes.length)).toEqual([0, 1])
    expect(removeWeek(p, 2).weeks.map((w) => w.changes[0]?.reps)).toEqual([undefined, 3])
  })
  it('sets, replaces and clears a day; adds, replaces and removes a change', () => {
    let p = setDay(program([]), 1, 3, 'lower')
    expect(p.weeks[0].days).toEqual([{ weekday: 0, routine_id: 'upper' }, { weekday: 3, routine_id: 'lower' }])
    p = setDay(setDay(p, 1, 0, 'full'), 1, 3, null)
    expect(p.weeks[0].days).toEqual([{ weekday: 0, routine_id: 'full' }])
    let q = setChange(program([], []), 2, change({ reps: 1 }))
    q = setChange(q, 2, change({ reps: 5 }), 0)
    expect(q.weeks[1].changes.map((c) => c.reps)).toEqual([5])
    expect(setChange(q, 2, null, 0).weeks[1].changes).toEqual([])
  })
  it('lists the exercises of a week once and spreads a suggested program over the days', () => {
    const week = { days: [{ weekday: 0 as const, routine_id: 'upper' }, { weekday: 3 as const, routine_id: 'upper' }], changes: [] }
    expect(weekExercises(week, [upper]).map((e) => e.exercise.id)).toEqual(['bench', 'row'])
    expect(spreadOverWeek(['a', 'b', 'c'], 3).map((d) => d.weekday)).toEqual([0, 2, 4])
    expect(spreadOverWeek(['p', 'q', 'r'], 6).map((d) => d.routine_id)).toEqual(['p', 'q', 'r', 'p', 'q', 'r'])
    expect(spreadOverWeek([], 4)).toEqual([])
  })
  it('describes a change', () => {
    expect(describeAmounts(change({ reps: -4, weight_kg: '2.50' }), units)).toBe('−4 pon. · +2,5 kg')
  })
})
