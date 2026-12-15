/**
 * A made-up program for tests: three workouts a week for 14 weeks, written out week by week as a
 * Word file, and what every week of it is. The rules of the progression are typical of a beginner's
 * plan; the numbers are invented (every exercise starts at 50 kg):
 * - a rule without a number adds 2.5 kg, removes 4 reps or adds 2;
 * - a range of kilograms ("1-5 kg") is its lower end;
 * - week 8 is a deload: 30 % less weight than week 7, the same sets and reps;
 * - week 9 is week 7 again, word for word; week 10 goes on from week 7;
 * - from week 11, exercises 2 and 5 have a tempo;
 * - the abs circuit has 3 rounds, 4 from week 5 and 5 from week 10.
 */

export interface SampleExercise { name: string; sets: number; reps: number; weight: number; tempo: string; rir: string }
export interface SampleWorkout { name: string; exercises: SampleExercise[]; note: string }
export interface SampleWeek { number: number; heading: string; repeats: number | null; workouts: SampleWorkout[] }

const WORKOUTS: { name: string; exercises: [string, number, number][]; tempo: [string, string] }[] = [
  {
    name: 'TRENING 1 – ANTERIOR (PREDNJI LANAC)', tempo: ['3-2-1-0', '3-2-1-0'],
    exercises: [['Leg press', 4, 10], ['Goblet čučanj', 3, 12], ['Ekstenzija nogu', 2, 14], ['Sklekovi', 3, 12],
      ['Chest press', 3, 10], ['Potisak bučicama za ramena', 3, 12], ['Letenje sa strane', 3, 10], ['Biceps pregib bučicama', 3, 10]],
  },
  {
    name: 'TRENING 2 – POSTERIOR (ZADNJI LANAC)', tempo: ['3-2-1-0', '1-2-3-0'],
    exercises: [['Glute bridge', 4, 10], ['Rumunsko mrtvo dizanje bučicama', 3, 12], ['Leg curl', 2, 14], ['Lat široki hvat', 3, 12],
      ['Veslanje na mašini', 3, 10], ['Lat pull down', 3, 12], ['Letenje za zadnje rame', 3, 10], ['Triceps šipka na kablu', 3, 10]],
  },
  {
    name: 'TRENING 3 – CELO TELO', tempo: ['3-2-1-0', '1-2-3-0'],
    exercises: [['Čučanj na Smit mašini', 4, 10], ['Hiperekstenzija', 3, 12], ['Iskoraci', 2, 16], ['Lat uski podhvat', 3, 12],
      ['Jednoručno veslanje bučicom', 3, 10], ['Shoulder press usko', 3, 12], ['Biceps kanap na kablu', 3, 10], ['Triceps kanap na kablu', 3, 10]],
  },
]

type Rule = { reps?: number; weight?: number; sets?: number }
/** What changes in a week, by exercise (1-8), on top of the week before. */
const RULES: Record<number, Record<number, Rule>> = {
  2: Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((n) => [n, { weight: 2.5 }])),
  3: { 1: { reps: 2 }, 2: { reps: 2 }, 4: { reps: 2 }, 6: { reps: 2 }, 7: { reps: 2 }, 8: { reps: 2 } },
  4: { 1: { reps: 2 }, 5: { reps: 2 }, 7: { reps: 2 }, 8: { reps: 2 }, 2: { reps: -4, weight: 1 }, 3: { reps: -4, weight: 1 }, 4: { reps: -4, weight: 1 }, 6: { reps: -4, weight: 1 } },
  5: { 1: { reps: -4, weight: 2.5 }, 7: { reps: -4, weight: 2.5 }, 8: { reps: -4, weight: 2.5 }, 2: { reps: 2 }, 3: { reps: 2 }, 4: { reps: 2 }, 5: { reps: 2 } },
  6: { 1: { reps: 2 }, 2: { reps: 2 }, 7: { reps: 2 }, 8: { reps: 2 }, 5: { reps: -4, weight: 5 } },
  7: { 1: { reps: 2 }, 3: { reps: 2 }, 5: { reps: 2 }, 6: { reps: 2 } },
  10: { 1: { reps: -4, weight: 5 }, 3: { sets: 1, reps: -2 }, 4: { sets: 1, reps: -2 }, 6: { sets: 1, reps: -2 }, 7: { reps: 2 }, 8: { reps: 2 } },
  11: { 1: { reps: 2 }, 3: { reps: 2 }, 4: { reps: 2 }, 6: { reps: 2 }, 7: { reps: -4, weight: 2.5 }, 8: { reps: -4, weight: 2.5 } },
  12: { 1: { reps: 2 }, 4: { reps: 2 }, 7: { reps: 2 }, 8: { reps: 2 }, 2: { reps: -4, weight: 2.5 }, 5: { reps: -4, weight: 2.5 } },
  13: { 1: { reps: -4, weight: 2.5 }, 3: { reps: -4, weight: 2.5 }, 4: { reps: -4, weight: 2.5 }, 6: { reps: 2 }, 7: { reps: 2 }, 8: { reps: 2 }, 2: { reps: 2 }, 5: { reps: 2 } },
  14: { 1: { reps: 2 }, 2: { reps: 2 }, 4: { reps: 2 }, 5: { reps: 2 }, 6: { reps: -4, weight: 1 } },
}

const HEADINGS: Record<number, string> = {
  1: 'Adaptacija', 2: 'Povećanje kilaže na svim vežbama', 8: 'Deload: kilaža manja za 30 %', 9: 'Ponavljanje nedelje 7', 11: 'Vežbe 2 i 5 se rade tempom',
}

const round = (n: number) => Math.round(n * 100) / 100
const rounds = (week: number) => (week >= 10 ? 5 : week >= 5 ? 4 : 3)

/** The 14 weeks as they are meant to be trained. */
export function sampleWeeks(): SampleWeek[] {
  let state = WORKOUTS.map((w) => w.exercises.map(([name, sets, reps]) => ({ name, sets, reps, weight: 50 })))
  const weeks: SampleWeek[] = []
  let week7 = state
  for (let number = 1; number <= 14; number++) {
    if (number === 10) state = week7
    if (RULES[number]) state = state.map((list) => list.map((e, i) => {
      const rule = RULES[number][i + 1] ?? {}
      return { ...e, sets: e.sets + (rule.sets ?? 0), reps: e.reps + (rule.reps ?? 0), weight: round(e.weight + (rule.weight ?? 0)) }
    }))
    if (number === 7) week7 = state
    const values = number === 8 ? state.map((list) => list.map((e) => ({ ...e, weight: round(e.weight * 0.7) }))) : number === 9 ? week7 : state
    const shown = number === 9 ? 7 : number
    weeks.push({
      number, heading: HEADINGS[number] ?? '', repeats: number === 9 ? 7 : null,
      workouts: WORKOUTS.map((w, at) => ({
        name: w.name,
        note: `Stomak: 3 vežbe po želji u krugu (gornji, donji i bočni trbušnjaci), svaka po 15 ponavljanja – ${rounds(shown)} kruga`,
        exercises: values[at].map((e, i) => ({
          ...e,
          tempo: shown >= 11 && (i === 1 || i === 4) ? w.tempo[i === 1 ? 0 : 1] : '',
          rir: shown === 1 ? '4-6' : shown === 2 ? '1-3' : '',
        })),
      })),
    })
  }
  return weeks
}

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const paragraph = (text: string) => `<w:p><w:r><w:t xml:space="preserve">${escape(text)}</w:t></w:r></w:p>`
const cell = (text: string) => `<w:tc>${paragraph(text)}</w:tc>`
const row = (cells: string[]) => `<w:tr>${cells.map(cell).join('')}</w:tr>`
const kg = (n: number) => String(n).replace('.', ',')

/** The program as a Word document: a heading for each week, a table for each workout, the abs under it. */
export function sampleDocumentXml(weeks = sampleWeeks()): string {
  const body = [paragraph('PROGRAM ZA POČETNI NIVO – 3 TRENINGA NEDELJNO')]
  for (const week of weeks) {
    body.push(paragraph(`NEDELJA ${week.number}${week.heading ? ` – ${week.heading}` : ''}`))
    if (week.repeats !== null) continue
    for (const workout of week.workouts) {
      body.push(paragraph(workout.name))
      body.push(`<w:tbl>${row(['Vežba', 'Serije', 'Ponavljanja', 'Kg', 'Tempo', 'RIR'])}${workout.exercises.map((e, i) => row([`${i + 1}. ${e.name}`, String(e.sets), String(e.reps), kg(e.weight), e.tempo, e.rir])).join('')}</w:tbl>`)
      body.push(paragraph(workout.note))
    }
  }
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body.join('')}</w:body></w:document>`
}

/** Every exercise name of the program. */
export const sampleExerciseNames = (): string[] => WORKOUTS.flatMap((w) => w.exercises.map(([name]) => name))
