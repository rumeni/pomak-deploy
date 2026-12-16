import { joinAmounts, linesOf, type Block } from './document'
import { plain, toLatin } from './words'

export interface ReadExercise {
  /** As written. */
  raw: string
  name: string
  sets: number | null
  reps: [number, number] | null
  seconds: number | null
  weight: number | null
  rpe: number | null
  rest: number | null
  toFailure: boolean
  /** What has no number of its own here, word for word: "Tempo 3-2-1-0", "RIR 4-6". */
  notes: string[]
}
export interface ReadWorkout {
  name: string
  /** 0 = Monday, when the document says so. */
  weekday: number | null
  exercises: ReadExercise[]
  /** The title above its table ("UPPER/LOWER, 4 TRENINGA"), when the document has more than one program; '' otherwise. */
  group: string
  /** The week of a program written out week by week ("NEDELJA 3"); null when the document has no weeks. */
  week: number | null
  /** Lines of the workout that are no exercise, word for word: a circuit, how to warm up. */
  notes: string[]
}
/** What the document says about a week besides its workouts. */
export interface ReadWeek {
  number: number
  /** Word for word: "Deload", "smanji kilažu za 30%". */
  notes: string[]
  /** "Ponavljanje nedelje 7": this week is that week again. */
  repeats: number | null
}
export interface ReadProgram {
  workouts: ReadWorkout[]
  weeks: ReadWeek[]
  /** "NEDELJA 4 - povećanje broja ponavljanja ...": weeks described in words, with no workouts written out under them. Shown, never worked out. */
  rules: string[]
}

/** "NEDELJA 3", "Недеља 3", "Week 3", "3. nedelja", "Sedmica 3:": the number and what follows it. */
export function weekHeading(line: string): { number: number; rest: string } | null {
  const text = plain(line)
  const m = /^(?:nedelj[aeiu]|sedmic[aeiu]|week|wk)\s*(?:br\s*|no\s*|broj\s*)?(\d{1,2})(?!\d)(.*)$/.exec(text)
    ?? /^(\d{1,2})\s*(?:st|nd|rd|th)?\s*(?:nedelj[aeiu]|sedmic[aeiu]|week)\b(.*)$/.exec(text)
  if (!m) return null
  const number = Number(m[1])
  // Up to 99, so that a program of too many weeks is told, not read as something else.
  if (number < 1) return null
  // What follows, as written (with its letters), without the dashes and colons after the number.
  const words = toLatin(line).replace(/^[^\d]*\d{1,2}\.?\s*(?:(?:st|nd|rd|th)\s*)?(?:nedelj\w*|sedmic\w*|week)?/i, '')
  return { number, rest: words.replace(/^[\s\-–—:.,)]+/, '').trim() }
}

/** "Ponavljanje nedelje 7", "isto kao nedelja 7", "repeat week 7", "same as week 7": the week repeated. */
export function repeatedWeek(text: string): number | null {
  const m = /\b(?:ponavlja\w*|ponovi\w*|isto kao|ista kao|kao|repeat\w*|same as)\s+(?:i\s+)?(?:nedelj\w*|sedmic\w*|week)\s*(?:br\s*)?(\d{1,2})\b/.exec(plain(text))
  return m ? Number(m[1]) : null
}

/** A line about how a workout is done rather than an exercise: a circuit, rounds, a superset. */
const NOTE_WORDS = /\b(krug\w*|kruzn\w*|circuit|rounds?|superset\w*|super serij\w*|giant set|dropset\w*|zagrevanj\w*|warm ?up|napomen\w*|note|deload|tempo|rir|po zelji)\b/

/** Explicit progression deltas are instructions, not workout or exercise names. */
const isProgressionNote = (line: string): boolean =>
  /^(?:ponavljanj[ae]|ponavlj\.?|pon\.?|reps?|repetitions?|serij[ae]|sets?|tezina|težina|kilaza|kilaža|kg|weight|load|rpe)\s*[:=]?\s*[+\-−–]\s*\d/i.test(toLatin(line).trim())

/** Word turns the marks of 30" and 2' into curly quotes. */
const straight = (text: string) => text.replace(/[“”„″]/g, '"').replace(/[‘’′]/g, "'")
const number = (text: string) => Number(text.replace(',', '.'))
const N = '\\d{1,3}(?:[.,]\\d{1,2})?'
/** 4x6-10, 3 X 12, 3x8+8, 4x30sek, 2x otkaz, 3x10x50kg */
const SCHEME = new RegExp(
  `(?<![\\d.,])(\\d{1,2})\\s*[x×*]\\s*(?:(\\d{1,3})\\s*[-–—/]\\s*(\\d{1,3})|(\\d{1,3})\\s*\\+\\s*\\d{1,3}|(\\d{1,3})|(otkaz\\w*|do otkaza|max\\w*|amrap|failure))(?![\\d])`
  + `(?:\\s*(sekund\\w*|sek\\w*|sec\\w*|s(?![a-z])|minut\\w*|min(?![a-z])|"|'))?(?:\\s*[x×*]\\s*(${N})(?:\\s*kg)?)?`, 'gi')
/** 3 serije po 10 ponavljanja */
const SPOKEN = /(\d{1,2})\s*(?:serij\w*|set\w*)\s*(?:x|po|od|,|-)?\s*(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?(?:\s*(?:ponavljanj\w*|pon\b\.?|rep\w*))?/gi
/** What can follow the sets and still belongs to them. */
const DETAILS: [keyof Pick<ReadExercise, 'weight' | 'rpe' | 'rest'> | 'rir' | 'minutes' | 'note', RegExp][] = [
  // Kept as written: a tempo has no number of its own in a plan, and a range of reps in reserve is no single RPE.
  ['note', /\btemp\w*\s*[:=]?\s*[\dx](?:\s*[-–/:]\s*[\dx]){2,3}\b/i],
  ['note', /\b(?:rir\s*[:=]?\s*\d{1,2}\s*[-–]\s*\d{1,2}|\d{1,2}\s*[-–]\s*\d{1,2}\s*(?:rir|u rezervi|ponavljanj\w* u rezervi|reps? in reserve))\b/i],
  ['note', new RegExp(`\\bRPE\\s*[:=]?\\s*${N}\\s*[-–—]\\s*${N}\\b`, 'i')],
  ['rpe', new RegExp(`rpe\\s*[:=]?\\s*(${N})|@\\s*(${N})(?![.,]?\\d|\\s*(?:kg|%))`, 'i')],
  ['rir', /rir\s*[:=]?\s*(\d)|(\d)\s*rir/i],
  ['minutes', /(?:pauz\w*|odmor\w*|rest)\s*[:=]?\s*(\d{1,2})\s*(?:min\w*|')/i],
  ['rest', /(?:pauz\w*|odmor\w*|rest)\s*[:=]?\s*(\d{1,3})\s*(?:s\w*|")?/i],
  ['weight', new RegExp(`[@(]?\\s*(${N})\\s*(?:kg|kila\\w*|kilogram\\w*)\\)?|^\\s*\\((${N})\\)`, 'i')],
]
const BULLET = /^\s*(?:\d{1,2}\s*[.)](?!\d)\s*|[-•*–▪·]\s+)/

const WEEKDAYS: RegExp[] = [/\bpon(edeljak|edeljkom)?\b|\bmonday\b/, /\buto(rak|rkom)?\b|\btuesday\b/, /\bsre(da|dom|du)?\b|\bwednesday\b/, /\bcet(vrtak|vrtkom)?\b|\bthursday\b/,
  /\bpet(ak|kom)\b|\bfriday\b/, /\bsub(ota|otom|otu)?\b|\bsaturday\b/, /\bned(elja|eljom|elju)?\b(?! \d)|\bsunday\b/]
/** 0 = Monday; "Nedelja 2" is the second week, not a Sunday. */
export function weekdayIn(text: string): number | null {
  const clean = plain(text)
  const at = WEEKDAYS.findIndex((day) => day.test(clean))
  return at < 0 ? null : at
}

const HEADING = /^(trening|training|workout|dan|day)\b|\b(push|pull|legs?|upper|lower|full body|celo telo|gornji deo|donji deo|anterior|posterior)\b|^(grudi|ledja|ramena|ruke|noge|gluteus|prednja loza|zadnja loza|stomak|trbusnjaci|kardio)\b/
/** The name of a day, a workout or a group of muscles. */
export const isHeading = (line: string) => weekdayIn(line) !== null || HEADING.test(plain(line)) || /:\s*$/.test(line)

/** The exercises of one line, one for each "3x10" in it; null when there is none. */
export function readExercises(line: string): ReadExercise[] | null {
  const text = straight(toLatin(line)).replace(BULLET, '')
  // More sets than anybody does, or "2x100g" of a food: some other multiplication.
  const real = (m: RegExpExecArray) => Number(m[1]) >= 1 && Number(m[1]) <= 20 && !/^\s*(g|gr|gram\w*|ml|dl|l)(?![a-z])/i.test(text.slice(m.index + m[0].length))
  const found = [...text.matchAll(SCHEME)].filter(real)
  const matches = found.length ? found : [...text.matchAll(SPOKEN)].filter(real)
  if (!matches.length) return null
  let from = 0, tail = ''
  const result = matches.map((m, i): ReadExercise => {
    let name = text.slice(from, m.index)
    let after = text.slice(m.index + m[0].length, matches[i + 1]?.index)
    const spoken = !found.length
    const [low, high] = spoken ? [m[2], m[3]] : [m[2] ?? m[4] ?? m[5], m[3]]
    const unit = spoken ? '' : (m[7] ?? '').toLowerCase()
    const amount: [number, number] | null = low ? [Math.min(Number(low), Number(high ?? low)), Math.max(Number(low), Number(high ?? low))] : null
    const exercise: ReadExercise = {
      raw: text.trim(), name: '', sets: Number(m[1]), reps: unit ? null : amount, seconds: unit && amount ? amount[1] * (/^(min|')/.test(unit) ? 60 : 1) : null,
      weight: !spoken && m[8] ? number(m[8]) : null, rpe: null, rest: null, toFailure: !spoken && !!m[6], notes: [],
    }
    const take = (source: string) => {
      let rest = source
      for (const [field, pattern] of DETAILS) {
        const d = pattern.exec(rest)
        if (!d) continue
        const value = field === 'note' ? 0 : number(d[1] ?? d[2])
        if (field === 'note') exercise.notes.push(written(d[0]))
        else if (field === 'rir') exercise.rpe ??= 10 - value
        else if (field === 'minutes') exercise.rest ??= value * 60
        // "@100" without a unit can only be kilograms.
        else if (field === 'rpe') { if (value > 10) exercise.weight ??= value; else exercise.rpe ??= value }
        else exercise[field] ??= value
        rest = `${rest.slice(0, d.index)} ${rest.slice(d.index + d[0].length)}`
      }
      return rest
    }
    after = take(after)
    name = take(name)
    // With more exercises in a line, what is left after the sets is the next one's name.
    if (i + 1 < matches.length) from = text.length - (text.slice(m.index + m[0].length).length)
    tail = cleanName(after)
    exercise.name = cleanName(name) || (i + 1 < matches.length ? '' : tail)
    return exercise
  })
  // A sentence that happens to say "3x10" is not an exercise.
  return result.every((e) => e.name.split(' ').length <= 12) && tail.split(' ').length <= 6 ? result : null
}

/** Prose, a line of a table of contents: nothing to look for in it. */
const isProse = (line: string) => line.trim().split(/\s+/).length > 12 || /\.{3}|…|[?!]/.test(line)

const cleanName = (text: string) => text.replace(/^\s*[a-z]\s+(?=[A-ZČĆŠŽĐ])/, '').replace(/\(\s*\)/g, ' ').replace(/^[\s\-–—:;,.+|]+|[\s\-–—:;,.+|(]+$/g, '').replace(/\s+/g, ' ')
const bare = (line: string): ReadExercise => ({ raw: line.trim(), name: cleanName(toLatin(line).replace(BULLET, '')), sets: null, reps: null, seconds: null, weight: null, rpe: null, rest: null, toFailure: false, notes: [] })
/** "TEMPO 3-2-1-0" as "Tempo 3-2-1-0": the words of a note, the first letter only capital. */
const written = (text: string) => {
  const t = text.trim().replace(/\s+/g, ' ')
  return (/[a-zčćšžđ]/.test(t) ? t : t.charAt(0) + t.slice(1).toLowerCase()).replace(/\b(?:rir|rpe)\b/gi, (value) => value.toUpperCase())
}

type Column = 'name' | 'sets' | 'reps' | 'weight' | 'rpe' | 'rest' | 'workout' | 'week' | 'tempo' | 'rir' | 'notes'
const COLUMNS: [Column, RegExp][] = [
  ['name', /^(vezb[ae]|naziv( vezbe)?|exercises?|ime vezbe)$/], ['sets', /^(br(oj)? )?(sets?|serij[ae]|ser|setovi)$/], ['reps', /^(br(oj)? )?(reps?|repetitions?|ponavljanj[ae]|pon|ponav|ponavlj|ponavlja|ponavljan)$/],
  ['weight', /^(kg|kilaz[ae]|tezin[ae]( kg)?|opterecenje|weight|kilogrami|load)$/], ['rpe', /^rpe$/], ['rest', /^(pauz[ae]|odmor|rest)( (s|sek\w*|sec\w*|min\w*))?$/], ['workout', /^(trening|dan|day|workout|session)$/],
  ['week', /^(nedelj[ae]|sedmic[ae]|week|wk)( br)?$/], ['tempo', /^tempo$/], ['rir', /^(rir|u rezervi|reps in reserve)$/], ['notes', /^(napomen[ae]|komentar\w*|notes?|opis|comment\w*)$/],
]
/** Whether these cells are the names of columns: "Vežba | Set | Rep". */
export const isTrainingHeading = (cells: string[]): boolean => new Set(cells.map(columnOf).filter(Boolean)).size >= 2
const columnOf = (cell: string): Column | null => COLUMNS.find(([, pattern]) => pattern.test(plain(cell)))?.[0] ?? null

/** Seconds of "30 s", "30-45 sek" or "2 min" (the longer one); null when it is not a time. */
function secondsIn(text: string): number | null {
  const m = /(\d+(?:[.,]\d+)?)\s*(sek\w*|sec\w*|s|min\w*|"|')(?![a-z])/i.exec(straight(text))
  return m && Math.round(number(m[1]) * (/^(min|')/i.test(m[2]) ? 60 : 1))
}

/** A rest with the unit that stands in its heading: "Pauza (min)" over "3". */
const withUnit = (heading: string, cell: string): string => (/^\s*\d+(?:[.,]\d+)?\s*$/.test(cell) ? `${cell} ${/ (s|sek|sec|min)/.exec(plain(heading))?.[1] ?? ''}` : cell)

/** An exercise from the cells of a row under "rep | kg | set | rpe". */
function fromCells(name: string, cells: Partial<Record<Column, string>>): ReadExercise {
  const exercise = bare(name)
  const written = readExercises(name)?.[0]
  if (written) Object.assign(exercise, written)
  const range = (text?: string): [number, number] | null => {
    const n = [...(text ?? '').matchAll(/\d+/g)].map((m) => Number(m[0]))
    return n.length ? [Math.min(...n.slice(0, 2)), Math.max(...n.slice(0, 2))] : null
  }
  const one = (text?: string) => { const m = /\d+(?:[.,]\d+)?/.exec(text ?? ''); return m ? number(m[0]) : null }
  const reps = cells.reps ?? ''
  const combined = readExercises(`x ${reps}`)?.[0]
  if (combined) Object.assign(exercise, { sets: combined.sets, reps: combined.reps, seconds: combined.seconds, toFailure: combined.toFailure })
  else if (secondsIn(reps) !== null) exercise.seconds = secondsIn(reps)
  else if (/otkaz|max|amrap/i.test(reps)) exercise.toFailure = true
  else exercise.reps = range(reps) ?? exercise.reps
  exercise.sets = one(cells.sets) ?? exercise.sets
  exercise.weight = one(cells.weight) ?? exercise.weight
  const rpe = cells.rpe?.trim() ?? ''
  // A range is not a scalar RPE. Preserve it as written rather than choosing its first number.
  if (/^\d+(?:[.,]\d+)?$/.test(rpe)) exercise.rpe = number(rpe)
  else if (rpe && !/^[-–—]+$/.test(rpe)) { exercise.rpe = null; exercise.notes.push(`RPE ${rpe}`) }
  const rest = one(cells.rest)
  // A small number without a unit is in minutes.
  if (rest !== null) exercise.rest = secondsIn(cells.rest ?? '') ?? (rest <= 10 ? rest * 60 : rest)
  // Word for word, never turned into numbers it does not say.
  if (cells.tempo?.trim() && !/^[-–—]+$/.test(cells.tempo.trim())) exercise.notes.push(`Tempo ${cells.tempo.trim()}`)
  if (cells.rir?.trim() && !/^[-–—]+$/.test(cells.rir.trim())) exercise.notes.push(`RIR ${cells.rir.trim()}`)
  if (cells.notes?.trim()) exercise.notes.push(cells.notes.trim())
  return exercise
}

class Reader {
  workouts: ReadWorkout[] = []
  weeks = new Map<number, ReadWeek>()
  /** The last line that is neither an exercise nor a workout's name: a title over the next table. */
  title = ''
  private current: ReadWorkout | null = null
  /** The workout of the table just read: a note right under it ("Stomak: 3 kruga") is its own. */
  after: ReadWorkout | null = null
  private week: number | null = null
  private numbered = false
  private columns: { column: Column; at: number }[] | null = null

  start(name: string) {
    const clean = cleanName(toLatin(name).replace(BULLET, ''))
    this.current = { name: clean, weekday: weekdayIn(name), exercises: [], group: '', week: this.week, notes: [] }
    this.after = null
    this.numbered = false
    this.workouts.push(this.current)
  }

  /** "NEDELJA 3 - deload": from here on the workouts are week 3's; what follows the number is its note. */
  private startWeek(heading: { number: number; rest: string }) {
    this.week = heading.number
    this.current = null
    this.after = null
    const week = this.weeks.get(heading.number) ?? { number: heading.number, notes: [], repeats: null }
    this.weeks.set(heading.number, week)
    if (heading.rest) {
      week.repeats ??= repeatedWeek(heading.rest)
      week.notes.push(heading.rest)
    }
  }

  /** The week of a row in a table with a column of weeks. */
  setWeek(cell: string) {
    const n = weekHeading(cell) ?? (/^\s*(\d{1,2})\s*$/.test(cell) ? { number: Number(cell), rest: '' } : null)
    if (n && n.number >= 1 && n.number !== this.week) this.startWeek(n)
  }
  add(exercise: ReadExercise) {
    if (!this.current) { this.start(this.title); this.title = '' }
    this.current!.exercises.push(exercise)
  }
  /** A table starts on its own; its columns do not continue the text before it. */
  end() { this.current = null; this.columns = null }

  weekNumber() { return this.week }

  line(line: string, next?: string) {
    const week = weekHeading(line)
    if (week) { this.startWeek(week); return }
    if (isProgressionNote(line)) {
      const owner = this.current ?? this.after
      if (owner) owner.notes.push(line.trim())
      else if (this.week !== null) this.weeks.get(this.week)!.notes.push(line.trim())
      return
    }
    const typed = this.typedColumns(line)
    if (typed) return
    const exercises = readExercises(line)
    const last = this.current?.exercises[this.current.exercises.length - 1]
    if (exercises) {
      for (const exercise of exercises) {
        // "Biceps pregib bučicama" on one line and "4x10-12" on the next.
        if (!exercise.name && last && last.sets === null) { Object.assign(last, { ...exercise, name: last.name, raw: `${last.raw} ${exercise.raw}` }); continue }
        if (exercise.name) this.add(exercise)
      }
      if (BULLET.test(line)) this.numbered = true
      return
    }
    if (!/[a-zčćšžđ]{2}/i.test(toLatin(line))) return
    // "Ponavljanje nedelje 1" on its own line under the week's heading: the week, not a note to drop.
    const repeat = this.week !== null ? repeatedWeek(line) : null
    if (repeat !== null) {
      const week = this.weeks.get(this.week!)!
      week.repeats ??= repeat
      week.notes.push(line.trim())
      this.current = null
      this.after = null
      return
    }
    // How the workout or the week is done, word for word: kept, never dropped as prose.
    if (NOTE_WORDS.test(plain(line)) || isProse(line)) {
      const owner = this.current ?? this.after
      if (owner) owner.notes.push(line.trim())
      else if (this.week !== null) {
        const week = this.weeks.get(this.week)!
        week.repeats ??= repeatedWeek(line)
        week.notes.push(line.trim())
      }
      if (owner || this.week !== null || isProse(line)) return
    }
    this.after = null
    const nextIsSets = !!next && readExercises(next)?.[0]?.name === ''
    const item = BULLET.test(line)
    if (this.current && !nextIsSets && !item && (this.numbered || isHeading(line) || !this.current.exercises.length)) {
      if (!this.current.exercises.length) { this.title = this.current.name; this.workouts.pop() }
      this.start(line)
    } else if (this.current && (nextIsSets || item || this.current.exercises.length)) this.add(bare(line))
    else this.start(line)
  }

  /** "rep kg set rpe" typed in Notepad, with the numbers of each exercise under it. */
  private typedColumns(line: string): boolean {
    const cells = [...line.matchAll(/\S+/g)].map((m) => ({ text: m[0], at: m.index + m[0].length / 2 }))
    const columns = cells.map((c) => ({ column: columnOf(c.text), at: c.at }))
    if (columns.length >= 2 && columns.every((c) => c.column)) { this.columns = columns as { column: Column; at: number }[]; return true }
    if (!this.columns || readExercises(line)) return false
    const values = [...line.matchAll(/(?<=\s)\d+(?:[.,]\d+)?(?:[-–—]\d+(?:[.,]\d+)?)?(?=\s|$)/g)]
    const named = line.slice(0, values[0]?.index ?? line.length).trim()
    if (!named || (!values.length && isHeading(named))) { this.columns = values.length ? this.columns : null; return false }
    const wanted = this.columns.filter((c) => c.column !== 'name')
    const read: Partial<Record<Column, string>> = {}
    values.forEach((v, i) => {
      const at = v.index + v[0].length / 2
      const column = values.length === wanted.length ? wanted[i] : wanted.reduce((a, b) => (Math.abs(b.at - at) < Math.abs(a.at - at) ? b : a))
      read[column.column] = v[0]
    })
    this.add(fromCells(named, read))
    return true
  }
}

const hasSets = (cell: string | undefined) => !!cell && linesOf(cell).some((l) => readExercises(l))

function readTable(rows: string[][], reader: Reader) {
  // "Vežba | Serije | Ponavljanja | Kg": a row for each exercise.
  const head = rows.findIndex(isTrainingHeading)
  if (head >= 0) {
    const columns = rows[head].map(columnOf)
    const nameAt = columns.includes('name') ? columns.indexOf('name') : columns.findIndex((c) => c === null)
    for (const row of rows.slice(0, head)) { const title = row.find((c) => c.trim()); if (title) reader.start(title) }
    let workout = ''
    for (const row of rows.slice(head + 1)) {
      const cells: Partial<Record<Column, string>> = {}
      columns.forEach((c, i) => { if (c && c !== 'name') cells[c] = c === 'rest' ? withUnit(rows[head][i], row[i] ?? '') : row[i] ?? '' })
      // A new week starts its workouts again, even with the same names.
      if (cells.week?.trim()) { const before = reader.weekNumber(); reader.setWeek(cells.week); if (reader.weekNumber() !== before) workout = '' }
      if (cells.workout?.trim() && cells.workout !== workout) { workout = cells.workout; reader.start(workout) }
      const name = (row[Math.max(nameAt, 0)] ?? '').trim()
      if (!name || row.map(columnOf).filter(Boolean).length >= 2) continue
      if (!readExercises(name) && columns.every((c, i) => !c || c === 'name' || c === 'workout' || !row[i]?.trim())) reader.start(name)
      else {
        const exercise = fromCells(linesOf(name).join(' '), cells)
        // An unfamiliar named column should not silently lose its values.
        columns.forEach((column, i) => {
          const heading = rows[head][i]?.trim(), value = row[i]?.trim()
          if (column === null && i !== Math.max(nameAt, 0) && heading && value && !/^[-–—]+$/.test(value)) {
            exercise.notes.push(`${heading}: ${value}`)
          }
        })
        reader.add(exercise)
      }
    }
    return
  }
  // "Benč | 4x8" without headings: lines of one workout.
  const whole = rows.map((r) => joinAmounts(r).filter((c) => c.trim()))
  if (whole.every((r) => r.length <= 1) && whole.some((r, i) => hasSets(r[0]) && rows[i].filter((c) => c.trim()).length > 1)) {
    const lines = whole.flatMap((r) => linesOf(r[0] ?? ''))
    lines.forEach((line, i) => reader.line(line, lines[i + 1]))
    return
  }
  const width = Math.max(...rows.map((r) => r.length))
  const first = rows.findIndex((r) => r.some(hasSets))
  if (first < 0) return
  const under = (column: number) => rows.slice(first).some((r) => hasSets(r[column]))
  const filled = Array.from({ length: width }, (_, c) => c).filter(under)
  const readCell = (cell: string | undefined) => { const lines = linesOf(cell ?? ''); lines.forEach((line, i) => reader.line(line, lines[i + 1])) }
  // "Ponedeljak | vežbe…": a workout in each row.
  if (filled.length === 1 && filled[0] > 0 && rows.slice(first).some((r) => r[0]?.trim())) {
    for (const row of rows.slice(first)) { if (row[0]?.trim()) reader.start(linesOf(row[0]).join(' ')); readCell(row[filled[0]]) }
    return
  }
  // A workout in each column, its name above.
  for (const column of filled) {
    reader.end()
    const name = rows.slice(0, first).map((r) => r[column]?.trim()).filter(Boolean).pop()
    if (name) reader.start(linesOf(name).join(' '))
    for (const row of rows.slice(first)) readCell(row[column])
  }
}

/** The workouts of a document with their exercises, as written; nothing is looked up here. */
export function readTraining(blocks: Block[]): ReadWorkout[] {
  return readProgram(blocks).workouts
}

/** The workouts of a document, and its weeks when it is written out week by week. */
export function readProgram(blocks: Block[]): ReadProgram {
  const reader = new Reader()
  const titles = new Map<ReadWorkout, string>()
  let tableNotes: string[] = []
  const nextContent = (i: number) => {
    let j = i + 1
    while (blocks[j]?.kind === 'text' && isProgressionNote((blocks[j] as { text: string }).text)) j++
    return blocks[j]
  }
  blocks.forEach((block, i) => {
    if (block.kind === 'text') {
      const next = blocks[i + 1]
      if (isProgressionNote(block.text) && nextContent(i)?.kind === 'table' && reader.title) {
        tableNotes.push(block.text.trim())
        return
      }
      if (nextContent(i)?.kind === 'table' && !isProgressionNote(block.text)) reader.title = isProse(block.text) ? '' : block.text.trim()
      reader.line(block.text, next?.kind === 'text' ? next.text : undefined)
      return
    }
    const before = new Set(reader.workouts)
    const title = reader.title
    reader.end()
    readTable(block.rows, reader)
    const added = reader.workouts.filter((w) => !before.has(w))
    for (const workout of added) titles.set(workout, title)
    reader.end()
    const filled = added.filter((w) => w.exercises.length)
    if (tableNotes.length) {
      // For a single workout the note belongs to it; for a shared table, preserve it on each workout.
      for (const workout of filled) workout.notes.unshift(...tableNotes)
      tableNotes = []
    }
    reader.after = filled.length === 1 ? filled[0] : null
    reader.title = ''
  })
  const found = reader.workouts.filter((w) => w.exercises.some((e) => e.sets !== null))
  // "Trening 1" of two programs in one document: told apart by the title above each table.
  // A title is a program's when it stands over several workouts; "Ponedeljak" over one table is that workout's own name.
  const groups = new Map<string, number>()
  for (const w of found) groups.set(titles.get(w) ?? '', (groups.get(titles.get(w) ?? '') ?? 0) + 1)
  const many = groups.size > 1 && !groups.has('') && [...groups].every(([title]) => weekdayIn(title) === null) && [...groups.values()].some((n) => n > 1)
  const workouts = found.map((w) => {
    const whole = cleanName(toLatin(titles.get(w) ?? ''))
    const title = cleanName(whole.split('(')[0])
    // The same name in another week is the same workout, not another program's.
    const same = found.filter((x) => plain(x.name) === plain(w.name) && x.week === w.week).length > 1
    return { ...w, name: (same && title && plain(title) !== plain(w.name) ? `${w.name} · ${title}` : w.name).slice(0, 100), group: many ? whole : '' }
  })
  // Weeks only described ("povećanje kilaže za 2,5 kg"): the starting week is read; the words are shown.
  const lines = blocks.flatMap((b) => (b.kind === 'text' ? linesOf(b.text) : b.rows.flatMap((r) => r.flatMap((c) => linesOf(c)))))
  // Workouts of one week at most (or none named) and no repeated week: the other weeks are only words.
  const written = new Set(workouts.map((w) => w.week).filter((w) => w !== null))
  const oneWeek = written.size <= 1 && ![...reader.weeks.values()].some((w) => w.repeats !== null)
  const described = !oneWeek ? [] : lines.filter((l) => { const h = weekHeading(l); return h && (!written.has(h.number) || h.rest) })
  return { workouts, weeks: [...reader.weeks.values()].sort((a, b) => a.number - b.number), rules: described }
}

/** How many lines say "3x10": whether this is a training plan at all. */
export const trainingLines = (lines: string[]): number => lines.filter((l) => readExercises(l)).length
