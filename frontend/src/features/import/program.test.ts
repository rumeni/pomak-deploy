// @vitest-environment happy-dom
import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'

import type { Exercise, Routine, RoutinePayload } from '../training/api'
import { changeTotals, placesIn, routineInWeek, type ProgramWeek } from '../training/myProgram'
import { textBlocks, type Block } from './document'
import { nameKey } from './memory'
import { readProgram, readTraining } from './parseTraining'
import { buildProgram, isMultiWeek, type BuiltProgram } from './program'
import { sampleDocumentXml, sampleExerciseNames, sampleWeeks } from './program.fixture'
import { readPlanFile } from './readFile'

const exercise = (name: string, measurement = 'weight_reps'): Exercise => ({
  id: `id-${nameKey(name).replace(/ /g, '-')}`, name, aliases: '', equipment: 'barbell', measurement, load_mode: 'total', muscle: 'chest', instructions: '', is_custom: false,
} as Exercise)

/** Every written name is an exercise of its own; push-ups and planks are done without a load. */
function catalogOf(names: string[]) {
  const all = new Map(names.map((n) => [nameKey(n), exercise(n, /sklek|push ?up|plank/i.test(n) ? 'bodyweight_reps' : 'weight_reps')]))
  return (key: string) => all.get(key) ?? null
}

const words = { toFailure: 'Do otkaza', seconds: (n: number) => `${n} s`, ownWeek: (name: string, week: number) => `${name} · nedelja ${week}` }
const stableIds = () => { const ids = new Map<string, string>(); return (key: string) => { if (!ids.has(key)) ids.set(key, `r${ids.size + 1}`); return ids.get(key)! } }
const build = (blocks: Block[], names?: string[]) => {
  const read = readProgram(blocks)
  const all = names ?? read.workouts.flatMap((w) => w.exercises.map((e) => e.name))
  return buildProgram(read, { chosen: catalogOf(all), idFor: stableIds(), notes: words })
}
const text = (lines: string[]) => textBlocks(lines.join('\n'))

/** The routine as the server gives it back: with its exercises. */
function asRoutine(payload: RoutinePayload, names: string[]): Routine {
  const chosen = catalogOf(names)
  const byId = new Map(names.map((n) => [chosen(nameKey(n))!.id, chosen(nameKey(n))!]))
  return {
    id: payload.id!, name: payload.name, notes: payload.notes, created_at: '', updated_at: '',
    exercises: payload.exercises.map(({ exercise_id, ...rest }) => ({ ...rest, exercise: byId.get(exercise_id)! })),
  }
}

/** What is trained in each workout of a week: [workout, [exercise, sets, reps, kg, notes]]. */
function trained(built: BuiltProgram, week: number, names: string[], weeks: ProgramWeek[] = built.weeks) {
  return weeks[week - 1].days.map((day) => {
    const routine = routineInWeek(asRoutine(built.routines.find((r) => r.id === day.routine_id)!, names), weeks, week)
    return {
      name: routine.name, notes: routine.notes,
      exercises: routine.exercises.map((e) => ({
        name: e.exercise.name, sets: e.sets.length, reps: e.sets[0].reps_min, repsMax: e.sets[0].reps_max,
        kg: e.sets[0].weight_kg === null ? null : Number(e.sets[0].weight_kg), notes: e.notes,
      })),
    }
  })
}

const sampleFile = () => new File([zipSync({ 'word/document.xml': strToU8(sampleDocumentXml()) }) as BlobPart], 'program.docx')

describe('a program written out week by week', () => {
  it('14 weeks of three workouts: every week as written, after saving and reading back', async () => {
    const blocks = await readPlanFile(sampleFile())
    const read = readProgram(blocks)
    expect(isMultiWeek(read)).toBe(true)
    expect(read.rules).toEqual([])
    const names = sampleExerciseNames()
    const built = build(blocks, names)
    expect(built.warnings).toEqual([{ kind: 'bodyweightLoad', exercise: 'Sklekovi' }])
    expect(built.weeks).toHaveLength(14)
    expect(built.workouts).toBe(42)
    expect(built.preview.flatMap((w) => w.workouts.flatMap((x) => x.exercises))).toHaveLength(336)
    // Three workouts, never one for a single week: every week is said by changes of the first.
    expect(built.routines.map((r) => [r.name, r.exercises.length])).toEqual([
      ['TRENING 1 – ANTERIOR (PREDNJI LANAC)', 8], ['TRENING 2 – POSTERIOR (ZADNJI LANAC)', 8], ['TRENING 3 – CELO TELO', 8]])
    expect(built.weeks.flatMap((w) => w.changes).every((c) => c.scope === 'once' && c.routine_id && c.occurrence === null)).toBe(true)

    // As the server keeps it and gives it back.
    const saved: ProgramWeek[] = JSON.parse(JSON.stringify(built.weeks))
    const expected = sampleWeeks()
    for (const week of expected) {
      const got = trained(built, week.number, names, saved)
      expect(got.map((w) => w.name)).toEqual(week.workouts.map((w) => w.name))
      week.workouts.forEach((workout, i) => {
        // The week's words with every workout of the week (week 9's are week 7's), then the workout's own.
        const heading = expected[(week.repeats ?? week.number) - 1].heading
        expect(got[i].notes).toBe([heading, workout.note].filter(Boolean).join('\n'))
        expect(got[i].exercises.map((e) => e.name)).toEqual(workout.exercises.map((e) => e.name))
        workout.exercises.forEach((e, j) => {
          const g = got[i].exercises[j]
          const notes = [e.tempo && `Tempo ${e.tempo}`, e.rir && `RIR ${e.rir}`, e.name === 'Sklekovi' && `${String(e.weight).replace('.', ',')} kg`].filter(Boolean).join('\n')
          expect([week.number, e.name, g.sets, g.reps, g.repsMax, g.kg, g.notes]).toEqual([week.number, e.name, e.sets, e.reps, e.reps, e.name === 'Sklekovi' ? null : e.weight, notes])
        })
      })
    }
    // Week 1 is the plan itself; week 8 is 30 % lighter than week 7 with the same sets and reps; week 9 is week 7.
    expect(trained(built, 1, names)[0].exercises[0]).toMatchObject({ name: 'Leg press', sets: 4, reps: 10, kg: 50, notes: 'RIR 4-6' })
    const [w7, w8, w9] = [7, 8, 9].map((n) => trained(built, n, names))
    w8.forEach((workout, i) => workout.exercises.forEach((e, j) => {
      const before = w7[i].exercises[j]
      expect([e.sets, e.reps]).toEqual([before.sets, before.reps])
      if (before.kg !== null) expect(e.kg).toBeCloseTo(before.kg * 0.7, 2)
    }))
    expect(w9).toEqual(w7)
    expect(built.preview[8]).toMatchObject({ number: 9, repeats: 7 })
    // Week 10 goes on from week 7 (leg press 14 reps at 55 kg), not from the deload: 10 reps at 60 kg.
    expect(trained(built, 7, names)[0].exercises[0]).toMatchObject({ reps: 14, kg: 55 })
    expect(trained(built, 10, names)[0].exercises[0]).toMatchObject({ reps: 10, kg: 60 })
    // A tempo from week 11 only, and other tempos in other workouts.
    expect([10, 11, 14].map((n) => trained(built, n, names).map((w) => w.exercises[4].notes))).toEqual([['', '', ''], ['Tempo 3-2-1-0', 'Tempo 1-2-3-0', 'Tempo 1-2-3-0'], ['Tempo 3-2-1-0', 'Tempo 1-2-3-0', 'Tempo 1-2-3-0']])
    // Changes of a week are counted once, never added to those before: leg press in week 14 is 12 reps at 62.5 kg.
    const legPress = built.routines[0].exercises[0].exercise_id
    expect(changeTotals(built.weeks, 14, legPress, false, placesIn(asRoutine(built.routines[0], names))[0])).toMatchObject({ reps: 2, weight: 12.5 })
  })

  it('shows what changed against the week before', async () => {
    const built = build(await readPlanFile(sampleFile()), sampleExerciseNames())
    const legPress = (week: number) => built.preview[week - 1].workouts[0].exercises[0]
    expect(legPress(1).differences).toEqual([])
    expect(legPress(2).differences).toEqual([{ field: 'weight', by: 2.5 }, { field: 'note', text: 'RIR 1-3' }])
    expect(legPress(5).differences).toEqual([{ field: 'reps', by: -4 }, { field: 'weight', by: 2.5 }])
    expect(built.preview[9].workouts[0].exercises[2].differences).toEqual([{ field: 'sets', by: 1 }, { field: 'reps', by: -2 }])
    expect(built.preview[10].workouts[0].exercises[1].differences).toEqual([{ field: 'note', text: 'Tempo 3-2-1-0' }])
    // The abs: 3 rounds, then 4 from week 5.
    expect([4, 5, 6].map((n) => built.preview[n - 1].workouts[0].changedNotes.map((t) => t.slice(-7)))).toEqual([[], ['4 kruga'], []])
  })

  it('the same exercise with its own progression in each workout and at each appearance', () => {
    const built = build(text([
      'Nedelja 1', 'Trening A', 'Bench press 3x10 50kg', 'Bench press 3x10 40kg', 'Trening B', 'Bench press 3x8 60kg',
      'Nedelja 2', 'Trening A', 'Bench press 3x10 52,5kg', 'Bench press 3x12 40kg', 'Trening B', 'Bench press 3x8 65kg',
    ]))
    expect(built.routines).toHaveLength(2)
    const [a, b] = built.routines.map((r) => r.id)
    expect(built.weeks[1].changes.map((c) => [c.routine_id, c.occurrence, c.reps, Number(c.weight_kg)])).toEqual([[a, 1, 0, 2.5], [a, 2, 2, 0], [b, null, 0, 5]])
    const week2 = trained(built, 2, ['Bench press'])
    expect(week2.map((w) => w.exercises.map((e) => [e.reps, e.kg]))).toEqual([[[10, 52.5], [12, 40]], [[8, 65]]])
  })

  it('a workout with other exercises in a week gets its own, and the next week is the plan again', () => {
    const built = build(text([
      'Week 1', 'Day 1', 'Squat 3x5 100kg', 'Row 3x8 60kg', 'Curl 3x10 20kg',
      'Week 2', 'Day 1', 'Row 3x8 62,5kg', 'Squat 3x5 105kg', 'Lunge 3x10 30kg',
      'Week 3', 'Day 1', 'Squat 3x5 110kg', 'Row 3x8 65kg', 'Curl 3x10 22,5kg',
    ]))
    expect(built.routines.map((r) => r.name)).toEqual(['Day 1', 'Day 1 · nedelja 2'])
    expect(built.weeks.map((w) => w.days.map((d) => d.routine_id))).toEqual([['r1'], ['r2'], ['r1']])
    expect(built.preview[1].workouts[0]).toMatchObject({ own: true, removed: ['Curl'] })
    expect(built.preview[1].workouts[0].exercises.map((e) => [e.name, e.differences])).toEqual([
      ['Row', [{ field: 'weight', by: 2.5 }]], ['Squat', [{ field: 'weight', by: 5 }]], ['Lunge', [{ field: 'added' }]]])
    const names = ['Squat', 'Row', 'Curl', 'Lunge']
    expect(trained(built, 2, names)[0].exercises.map((e) => [e.name, e.kg])).toEqual([['Row', 62.5], ['Squat', 105], ['Lunge', 30]])
    expect(trained(built, 3, names)[0].exercises.map((e) => [e.name, e.kg])).toEqual([['Squat', 110], ['Row', 65], ['Curl', 22.5]])
  })

  it('a week repeated on a line of its own under its heading, in English and Serbian', () => {
    for (const repeat of ['repeat week 1', 'Ponavljanje nedelje 1']) {
      const built = build(text(['Week 1', 'A', 'Squat 3x5 100kg', 'Week 2', 'A', 'Squat 3x5 105kg', 'Week 3', repeat]))
      expect([built.preview[2].repeats, built.warnings]).toEqual([1, []])
      expect(trained(built, 3, ['Squat'])[0].exercises[0].kg).toBe(100)
    }
  })

  it('weeks with more or fewer workouts, and other days', () => {
    const built = build(text([
      'Nedelja 1', 'Ponedeljak', 'Benč 3x10 50kg', 'Sreda', 'Čučanj 3x10 60kg', 'Petak', 'Mrtvo dizanje 3x5 80kg',
      'Nedelja 2', 'Utorak', 'Benč 3x10 52,5kg', 'Četvrtak', 'Čučanj 3x10 62,5kg',
    ]))
    expect(built.weeks.map((w) => w.days.map((d) => d.weekday))).toEqual([[0, 2, 4], [1, 3]])
    expect(built.workouts).toBe(5)
  })

  it('52 weeks, and no more than that', () => {
    const lines = (weeks: number) => Array.from({ length: weeks }, (_, i) => [`Nedelja ${i + 1}`, 'Trening', `Benč 3x10 ${50 + i}kg`]).flat()
    const built = build(text(lines(52)))
    expect([built.weeks.length, built.workouts, built.warnings]).toEqual([52, 52, []])
    expect(trained(built, 52, ['Benč'])[0].exercises[0].kg).toBe(101)
    expect(build(text(lines(53))).warnings).toEqual([{ kind: 'tooManyWeeks', weeks: 53 }])
  })

  it('says what is missing or unclear instead of making it up', () => {
    const built = build(text([
      'Trening', 'Benč 3x10',
      'Nedelja 1', 'Trening', 'Benč 3x10',
      'Nedelja 2', 'Trening', 'Benč 3x12',
      'Nedelja 4', 'Trening', 'Benč 3x8',
      'Nedelja 5 - ponavljanje nedelje 3',
    ]))
    expect(built.warnings).toEqual([{ kind: 'noWeek', workout: 'Trening' }, { kind: 'repeatMissing', week: 5, of: 3 }, { kind: 'missingWeek', week: 3 }, { kind: 'missingWeek', week: 5 }])
    // A load that is not written stays empty, in every week.
    expect(trained(built, 2, ['Benč'])[0].exercises[0]).toMatchObject({ reps: 12, kg: null })
  })

  it('a document with one week and rules in words is no program of weeks: the rules are shown', () => {
    const read = readProgram(text(['TRENING 1', '1. Leg press 4x10', '2. Chest press 3x10', 'NEDELJA 1- Adaptacija', 'NEDELJA 2- Povećanje kilaže na svim vežbama']))
    expect(isMultiWeek(read)).toBe(false)
    expect(read.rules).toEqual(['NEDELJA 1- Adaptacija', 'NEDELJA 2- Povećanje kilaže na svim vežbama'])
  })

  it('workouts under "Week 1" and later weeks only in words: the words are shown', () => {
    const read = readProgram(text(['Week 1', 'Day A', 'Squat 3x5 100kg', 'Week 2 - add 2.5 kg to all exercises', 'Week 3 - add 2 reps']))
    expect(isMultiWeek(read)).toBe(false)
    expect(read.rules).toEqual(['Week 2 - add 2.5 kg to all exercises', 'Week 3 - add 2 reps'])
  })

  it('weeks in Cyrillic, in English and in a table with a column of weeks', () => {
    const cyrillic = readProgram(text(['НЕДЕЉА 1', 'Тренинг 1', 'Бенч 3x10 50кг', 'НЕДЕЉА 2 - деload', 'Тренинг 1', 'Бенч 3x10 35кг']))
    expect(cyrillic.workouts.map((w) => [w.week, w.name, w.exercises[0].weight])).toEqual([[1, 'Trening 1', 50], [2, 'Trening 1', 35]])
    const english = readProgram(text(['Week 1: intro', 'Workout A', 'Squat 3x5 @ 100kg tempo 3-1-1-0', 'Wk 2', 'Workout A', 'Squat 3x5 @ 102.5kg RIR 1-2']))
    expect(english.workouts.map((w) => [w.week, w.exercises[0].weight, w.exercises[0].notes])).toEqual([[1, 100, ['tempo 3-1-1-0']], [2, 102.5, ['RIR 1-2']]])
    expect(english.weeks.map((w) => [w.number, w.notes])).toEqual([[1, ['intro']], [2, []]])
    const table: Block[] = [{
      kind: 'table', rows: [
        ['Week', 'Workout', 'Exercise', 'Sets', 'Reps', 'Kg', 'Tempo', 'RIR', 'Notes'],
        ['1', 'A', 'Squat', '3', '5', '100', '', '2-3', ''], ['1', 'A', 'Row', '3', '8', '60', '', '', 'superset with squat'],
        ['2', 'A', 'Squat', '3', '5', '105', '3-1-1-0', '', ''], ['2', 'A', 'Row', '3', '8', '62.5', '', '', ''],
      ],
    }]
    const read = readProgram(table)
    expect(read.workouts.map((w) => [w.week, w.name, w.exercises.map((e) => [e.name, e.weight, e.notes])])).toEqual([
      [1, 'A', [['Squat', 100, ['RIR 2-3']], ['Row', 60, ['superset with squat']]]], [2, 'A', [['Squat', 105, ['Tempo 3-1-1-0']], ['Row', 62.5, []]]]])
    const built = build(table)
    expect(trained(built, 2, ['Squat', 'Row'])[0].exercises.map((e) => [e.kg, e.notes])).toEqual([[105, 'Tempo 3-1-1-0'], [62.5, '']])
  })

  it('a program of one week reads as before', () => {
    const blocks = text(['Push', 'Benč 4x8 80kg', 'Pull', 'Veslanje 4x10'])
    expect(isMultiWeek(readProgram(blocks))).toBe(false)
    expect(readTraining(blocks).map((w) => [w.name, w.week, w.exercises.length])).toEqual([['Push', null, 1], ['Pull', null, 1]])
  })

  it('makes the same workouts with the same IDs again, so a second try saves nothing twice', async () => {
    const blocks = await readPlanFile(sampleFile())
    const ids = stableIds()
    const options = { chosen: catalogOf(sampleExerciseNames()), idFor: ids, notes: words }
    const [first, second] = [buildProgram(readProgram(blocks), options), buildProgram(readProgram(blocks), options)]
    expect(second.routines.map((r) => r.id)).toEqual(first.routines.map((r) => r.id))
    expect(second.weeks).toEqual(first.weeks)
  })
})


it('imports the 14-week Word fixture with Ponavlj. and RPE ranges, preserving every programmed repetition', async () => {
  const xml = sampleDocumentXml()
    .replaceAll('>Ponavljanja<', '>Ponavlj.<')
    .replaceAll('>RIR<', '>RPE<')
    .replaceAll('>4-6<', '>4–6<')
    .replaceAll('>1-3<', '>7–9<')
  const file = new File([zipSync({ 'word/document.xml': strToU8(xml) }) as BlobPart], 'abbreviated-program.docx')
  const blocks = await readPlanFile(file)
  const names = sampleExerciseNames()
  const built = build(blocks, names)
  expect(built.weeks).toHaveLength(14)
  expect(built.workouts).toBe(42)
  expect(built.preview.flatMap((w) => w.workouts.flatMap((x) => x.exercises))).toHaveLength(336)
  for (const week of sampleWeeks()) {
    const got = trained(built, week.number, names)
    expect(got.map((w) => w.exercises.map((e) => [e.sets, e.reps, e.repsMax]))).toEqual(
      week.workouts.map((w) => w.exercises.map((e) => [e.sets, e.reps, e.reps])),
    )
  }
  expect(trained(built, 1, names)[0].exercises[0].notes).toBe('RPE 4–6')
  expect(trained(built, 2, names)[0].exercises[0].notes).toBe('RPE 7–9')
})


it('keeps progression instructions before workout tables as notes instead of routine names', () => {
  const table = (name: string, reps: string): Block => ({
    kind: 'table', rows: [['Vežba', 'Serije', 'Ponavljanja'], [name, '3', reps]],
  })
  const blocks: Block[] = [
    ...text(['Nedelja 1', 'Trening 1']), table('Benč', '10'),
    ...text(['Trening 2']), table('Čučanj', '8'),
    ...text(['Nedelja 2', 'Trening 1', 'Ponavljanja +2: 1, 3, 5, 6']), table('Benč', '12'),
    ...text(['Trening 2', 'Ponavljanja +2: 1, 2, 7, 8; −4 i +5 kg: 5']), table('Čučanj', '10'),
  ]
  const read = readProgram(blocks)
  expect(read.workouts.map(w => w.name)).toEqual(['Trening 1', 'Trening 2', 'Trening 1', 'Trening 2'])
  expect(read.workouts[2].notes).toEqual(['Ponavljanja +2: 1, 3, 5, 6'])
  expect(read.workouts[3].notes).toEqual(['Ponavljanja +2: 1, 2, 7, 8; −4 i +5 kg: 5'])
  const built = build(blocks)
  expect(built.routines.map(r => r.name)).toEqual(['Trening 1', 'Trening 2'])
  expect(trained(built, 2, ['Benč', 'Čučanj']).map(w => w.exercises[0].reps)).toEqual([12, 10])
})

it('keeps inline progression instructions out of workout and exercise names', () => {
  const read = readProgram(text(['Nedelja 1', 'Trening 1', 'Benč 3x10', 'Nedelja 2', 'Trening 1', 'Ponavljanja +2: 1, 3, 5, 6', 'Benč 3x12']))
  expect(read.workouts.map(w => w.name)).toEqual(['Trening 1', 'Trening 1'])
  expect(read.workouts[1].notes).toEqual(['Ponavljanja +2: 1, 3, 5, 6'])
  expect(read.workouts[1].exercises.map(e => e.name)).toEqual(['Benč'])
})
