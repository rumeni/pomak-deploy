import { describe, expect, it } from 'vitest'

import type { Exercise, Routine, RoutineSet } from './api'
import {
  addWeek, applyEdits, changeTotals, describeAmounts, describeSets, editValue, newProgram, plannedRange, programStatus, programToday, removeWeek, routineInWeek, setChange, setDay,
  spreadOverWeek, stepped, weekExercises, type MyProgram, type ProgramChange,
} from './myProgram'

const set = (extra: Partial<RoutineSet> = {}): RoutineSet => ({ set_type: 'working', reps_min: 10, reps_max: 10, weight_kg: '50.00', duration_seconds: null, distance_m: null, rpe: null, ...extra })
const exercise = (id: string, extra: Partial<Exercise> = {}): Exercise => ({ id, name: id, aliases: '', equipment: 'barbell', measurement: 'weight_reps', load_mode: 'total', muscle: 'chest', instructions: '', is_custom: false, ...extra })
const routine = (id: string, items: Routine['exercises']): Routine => ({ id, name: id, notes: '', exercises: items, created_at: '', updated_at: '' })
const item = (id: string, sets: RoutineSet[], extra: Partial<Exercise> = {}) => ({ exercise: exercise(id, extra), rest_seconds: 90, notes: '', sets })
const change = (extra: Partial<ProgramChange>): ProgramChange => ({ exercise_id: 'bench', scope: 'onward', reps: 0, weight_kg: '0.00', sets: 0, seconds: 0, ...extra })
const units = { reps: 'pon.', sets: 'ser.', kg: 'kg', seconds: 's', rpe: 'RPE' }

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
  it('uses the completion slot and progressed weights even after missing calendar weeks', () => {
    const slot = { program_id: 'p1', starts_on: p.starts_on, week: 2, weekday: 0, cycle: 0, routine_id: 'upper' }
    const sequential = { ...p, next_slot: slot }
    const next = programToday(sequential, [upper], '2027-02-01')
    expect(next?.week).toBe(2)
    expect(next?.routine?.personal_slot).toMatchObject({ week: 2, cycle: 0 })
    expect(next?.routine?.exercises[0].sets[1].reps_min).toBe(12)
    expect(addWeek({ ...sequential, next_slot: { ...slot, cycle: 2 } }, true, '2027-02-01').starts_on).toBe(p.starts_on)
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
    expect(describeAmounts(change({ reps: -4, weight_kg: '2.50', rpe: '1.0' }), units)).toBe('−4 pon. · +2,5 kg · +1 RPE')
  })
})

describe('the table of a week\'s numbers', () => {
  const [item0] = upper.exercises
  const inWeek = (p: MyProgram, week: number) => routineInWeek(upper, p.weeks, week).exercises[0]

  it('steps by 1, kilograms by 0.5, and stops at the limits', () => {
    expect((['reps', 'weight', 'sets'] as const).map((f) => [stepped(item0, f, 1), stepped(item0, f, -1)])).toEqual([[11, 9], [50.5, 49.5], [4, 2]])
    const light = item('x', [set({ weight_kg: '0.00', reps_min: 1, reps_max: 1, rpe: '10.0' })])
    expect([stepped(light, 'weight', -1), stepped(light, 'reps', -1), stepped(light, 'sets', -1), stepped(light, 'rpe', 1)]).toEqual([null, null, null, null])
    const open = item('x', [set({ weight_kg: null })])
    expect([stepped(open, 'weight', 1), stepped(open, 'rpe', 1), stepped(open, 'rpe', -1)]).toEqual([0.5, 6, null])
  })

  it('stores the typed number as the difference, on top of the weeks before, in one change', () => {
    const p = program([], [change({ reps: 2 })], [change({ exercise_id: null, reps: 1 })])
    const edits = editValue(p, 3, item0, editValue(p, 3, item0, {}, 'reps', 8), 'weight', 52.5)
    const next = applyEdits(p, 3, edits, 'onward')
    expect(describeSets(inWeek(next, 3), units)).toBe('3 × 8 · 52,5 kg')
    expect(next.weeks[2].changes[1]).toEqual({ exercise_id: 'bench', scope: 'onward', reps: -5, weight_kg: '2.50', sets: 0, seconds: 0, rpe: '0.0' })
    expect(next.weeks[1]).toBe(p.weeks[1])
    // Another edit joins the same change; back to where it was, the change is gone.
    const back = applyEdits(next, 3, editValue(next, 3, item0, editValue(next, 3, item0, {}, 'reps', 13), 'weight', 50), 'onward')
    expect(back.weeks).toEqual(p.weeks)
    // With another duration it is a change of its own.
    expect(applyEdits(next, 3, editValue(next, 3, item0, {}, 'sets', 2), 'once').weeks[2].changes).toHaveLength(3)
  })

  it('fills in a value that the plan left open, only for that exercise', () => {
    const open = routine('open', [item('bench', [set({ weight_kg: null }), set({ weight_kg: null })])])
    const p = program([], [], [])
    const edits = editValue(p, 2, open.exercises[0], editValue(p, 2, open.exercises[0], {}, 'weight', 20), 'rpe', 7)
    const next = applyEdits(p, 2, edits, 'onward')
    const text = (q: MyProgram, week: number) => describeSets(routineInWeek(open, q.weeks, week).exercises[0], units)
    expect([1, 2, 3].map((w) => text(next, w))).toEqual(['2 × 10', '2 × 10 · 20 kg @ 7', '2 × 10 · 20 kg @ 7'])
    expect(text(applyEdits(next, 3, editValue(next, 3, open.exercises[0], {}, 'weight', 22.5), 'onward'), 3)).toBe('2 × 10 · 22,5 kg @ 7')
    expect(text(program([], [change({ exercise_id: null, weight_kg: '2.50' })]), 2)).toBe('2 × 10')
  })

  it('shows only what the server will take', () => {
    const timed = routine('t', [item('bench', [set({ reps_min: null, reps_max: null, weight_kg: null })], { measurement: 'duration' })])
    const typed = (value: number) => {
      const p = program([], [])
      const next = applyEdits(p, 2, editValue(p, 2, timed.exercises[0], {}, 'seconds', value), 'onward')
      return [next.weeks[1].changes[0].seconds, routineInWeek(timed, next.weeks, 2).exercises[0].sets[0].duration_seconds]
    }
    expect([typed(5400), typed(80_000)]).toEqual([[5400, 5400], [21_600, 21_600]])
  })

  it('moves sets that differ together', () => {
    const pyramid = routine('p', [item('bench', [set({ weight_kg: '50.00' }), set({ weight_kg: '60.00' })])])
    expect(plannedRange(pyramid.exercises[0], 'weight')).toEqual({ low: 50, high: 60 })
    const p = program([], [])
    const next = applyEdits(p, 2, editValue(p, 2, pyramid.exercises[0], {}, 'weight', 50.5), 'onward')
    expect(routineInWeek(pyramid, next.weeks, 2).exercises[0].sets.map((s) => s.weight_kg)).toEqual(['50.50', '60.50'])
  })
})

describe('changes and notes for one workout or one appearance', () => {
  // The squat twice in A (heavy, then light) and once in B.
  const a = routine('a', [item('squat', [set()]), item('row', [set()]), item('squat', [set()])])
  const b = routine('b', [item('squat', [set()])])
  const weeks: MyProgram['weeks'] = [
    { days: [], changes: [], notes: [{ routine_id: 'a', exercise_id: null, occurrence: null, text: 'Stomak: 3 kruga' }] },
    {
      days: [], changes: [
        change({ exercise_id: 'squat', routine_id: 'a', occurrence: 2, scope: 'once', reps: 2 }),
        change({ exercise_id: 'squat', routine_id: 'b', scope: 'once', weight_kg: '5.00' }),
      ],
      notes: [
        { routine_id: 'a', exercise_id: 'squat', occurrence: 2, text: 'Tempo 3-2-1-0' },
        { routine_id: null, exercise_id: null, occurrence: null, text: 'Deload' },
      ],
    },
  ]

  it('changes only its workout and appearance, and a week note stays in its week', () => {
    const inA = routineInWeek(a, weeks, 2)
    expect(inA.exercises.map((e) => [e.sets[0].reps_min, e.sets[0].weight_kg, e.notes])).toEqual([[10, '50.00', ''], [10, '50.00', ''], [12, '50.00', 'Tempo 3-2-1-0']])
    expect(inA.notes).toBe('Deload')
    expect(routineInWeek(b, weeks, 2).exercises[0].sets[0].weight_kg).toBe('55.00')
    expect(routineInWeek(a, weeks, 1).notes).toBe('Stomak: 3 kruga')
    expect(routineInWeek(b, weeks, 1).notes).toBe('')
    // Not carried to the next week, and nothing in week 3 that was "once" in week 2.
    const three = routineInWeek(a, [...weeks, { days: [], changes: [] }], 3)
    expect([three.notes, three.exercises[2].sets[0].reps_min, three.exercises[2].notes]).toEqual(['', 10, ''])
  })
  it('taking a workout off its last day takes its changes and notes along; the others stay', () => {
    const program: MyProgram = {
      name: 'P', starts_on: '2026-12-14',
      weeks: [{ days: [{ weekday: 0, routine_id: 'a' }, { weekday: 2, routine_id: 'b' }], changes: [] }, {
        days: [{ weekday: 0, routine_id: 'a' }, { weekday: 2, routine_id: 'b' }],
        changes: [change({ routine_id: 'a', scope: 'once', reps: 2 }), change({ routine_id: 'b', scope: 'once', reps: 2 }), change({ scope: 'once', reps: 1 })],
        notes: [{ routine_id: 'b', exercise_id: null, occurrence: null, text: 'B' }, { routine_id: null, exercise_id: null, occurrence: null, text: 'Deload' }],
      }],
    }
    // Still on week 2's Wednesday: nothing goes.
    expect(setDay(program, 1, 2, null).weeks[1].changes).toHaveLength(3)
    const gone = setDay(setDay(program, 1, 2, null), 2, 2, null)
    expect(gone.weeks[1].changes.map((c) => c.routine_id ?? null)).toEqual(['a', null])
    expect(gone.weeks[1].notes!.map((n) => n.text)).toEqual(['Deload'])
  })

  it('a change of every exercise of one workout leaves the other workouts as they are', () => {
    const only: MyProgram['weeks'] = [{ days: [], changes: [] }, { days: [], changes: [change({ exercise_id: null, routine_id: 'a', scope: 'once', reps: 2 })] }]
    expect(routineInWeek(a, only, 2).exercises.map((e) => e.sets[0].reps_min)).toEqual([12, 12, 12])
    expect(routineInWeek(b, only, 2).exercises[0].sets[0].reps_min).toBe(10)
  })
})
