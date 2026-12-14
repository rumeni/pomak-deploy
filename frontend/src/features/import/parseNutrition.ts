import { joinAmounts, linesOf, type Block } from './document'
import { readExercises, weekdayIn } from './parseTraining'
import { plain, stem, toLatin, words } from './words'

/** One food of a meal as written: "100g piletine", "2 velike tortilje", "Salata po želji". */
export interface ReadFood {
  raw: string
  name: string
  grams: number | null
  /** How many, when it is counted and not weighed, and of what ("parče", "kašika"). */
  count: number | null
  unit: string
  /** "po želji", "nešto čorbasto": nothing that could be weighed. */
  free: boolean
}
export interface ReadMeal { name: string; foods: ReadFood[] }
/** `weekday` null: the same every day. */
export interface ReadDay { weekday: number | null; meals: ReadMeal[] }

const FRACTIONS: Record<string, string> = { '½': '0.5', '¼': '0.25', '¾': '0.75' }
const NUMBERS: Record<string, number> = { pola: 0.5, jedan: 1, jedna: 1, jedno: 1, dva: 2, dve: 2, tri: 3, cetiri: 4, pet: 5, sest: 6 }
const N = '(\\d+\\s*/\\s*\\d+|\\d+(?:[.,]\\d+)?(?:\\s*[-–—]\\s*\\d+(?:[.,]\\d+)?)?)'
const WEIGHT = new RegExp(`(?:(\\d+)\\s*[x×]\\s*)?${N}\\s*(kg|kilogram\\w*|gr(?:am\\w*)?|g|ml|dl|l|lit\\w*)(?![a-zčćšžđ])\\.?`, 'i')
const PER: Record<string, number> = { k: 1000, g: 1, m: 1, d: 100, l: 1000 }
const UNITS = ['parce', 'kriska', 'snita', 'komad', 'kom', 'kasika', 'kasicica', 'solja', 'casa', 'saka', 'merica', 'konzerva', 'kesica', 'list', 'glavica', 'cen', 'pakovanje', 'porcija']
const UNIT_STEMS = new Map([...UNITS.map((u) => [stem(u), u] as const), [stem('parceta'), 'parce'] as const, [stem('parcadi'), 'parce'] as const])
/** Words that mean the same piece. */
const SAME_UNIT: Record<string, string> = { parce: 'kriska', snita: 'kriska', kom: 'komad' }
const SIZES = /^(velik|mal|srednj|obicn|veci|manj)/
const FREE = /\bpo zelji\b|\bpo izboru\b|\bpo volji\b|\bnesto\b|\bslobod|\bneogranicen|\bcheat\b|\bvoda\b|\bcaj\b|\bkafa\b/
const BULLET = /^\s*(?:\d{1,2}\s*[.)](?!\d)\s*|[-•*–▪·]\s*)/

const range = (text: string): number => {
  const fraction = /^(\d+)\s*\/\s*(\d+)$/.exec(text.trim())
  if (fraction) return Number(fraction[1]) / (Number(fraction[2]) || 1)
  const parts = text.split(/[-–—]/).map((p) => Number(p.trim().replace(',', '.')))
  return parts.reduce((a, b) => a + b, 0) / parts.length
}

export function readFood(line: string): ReadFood | null {
  let text = toLatin(line).replace(BULLET, '').replace(/[½¼¾]/g, (c) => FRACTIONS[c]).replace(/\s+/g, ' ').trim()
  if (!/[a-zčćšžđ]{2}/i.test(text)) return null
  const raw = text
  let grams: number | null = null, count: number | null = null, unit = ''
  const weight = WEIGHT.exec(text)
  if (weight) {
    grams = Math.round(Number(weight[1] ?? 1) * range(weight[2]) * PER[weight[3][0].toLowerCase()] * 10) / 10
    text = `${text.slice(0, weight.index)} ${text.slice(weight.index + weight[0].length)}`
  }
  // "2 kriške hleba", "hleb 2 kriške", "dva jaja"
  // A comma between digits is a decimal one: "1,5 merice".
  const tokens = text.replace(/[()]|,(?!\d)|(?<!\d),/g, ' ').split(' ').filter(Boolean)
  const kept: string[] = []
  tokens.forEach((token, i) => {
    const clean = plain(token)
    const value = /^\d/.test(token) && /^\d+(?:[.,]\d+)?(?:[-–]\d+(?:[.,]\d+)?)?x?$|^\d+\/\d+$/i.test(token) ? range(token.replace(/x$/i, '')) : i === 0 ? NUMBERS[clean] : undefined
    const unitWord = UNIT_STEMS.get(stem(clean))
    if (value !== undefined && count === null) count = value
    else if (unitWord && !unit && (count !== null || i === 0 || /^\d/.test(tokens[i - 1] ?? ''))) unit = SAME_UNIT[unitWord] ?? unitWord
    else if (count !== null && SIZES.test(clean) && !kept.length) { /* "velike": the portion is asked for anyway */ }
    else kept.push(token)
  })
  if (unit && count === null) count = 1
  const name = kept.join(' ').replace(/^[\s\-–—:;.+|]+|[\s\-–—:;.+|]+$/g, '')
  if (!name) return null
  const free = grams === null && FREE.test(plain(raw))
  return { raw, name, grams, count: grams === null ? count : null, unit: grams === null ? unit : '', free }
}

/** The foods of a line: "200ml mleka + voda", "3 jaja, 50g ovsenih". */
export function readFoods(line: string): ReadFood[] {
  const plus = withoutValues(line).split(/\s*\+\s*|;/)
  const parts = plus.flatMap((part) => {
    const byComma = part.split(/,\s+/)
    // "Piletina, belo meso" is one food; a list has an amount in more than one place.
    return byComma.length > 1 && byComma.filter((p) => /\d/.test(p)).length > 1 ? byComma : [part]
  })
  return parts.flatMap((p) => readFood(p) ?? [])
}

const TOTAL = /^(ukupno|total|suma|zbir|kalorij|makros|makronutrij|napomen|plan ishrane)/
/** Calories and macros written next to a food or under a day: "(143 kcal)", "P=130g UGH=275g". The app works them out itself. */
const VALUES = new RegExp(
  '[~≈]?\\d+(?:[.,]\\d+)?\\s*(?:kcal|kalorij\\w*)(?![a-z])'
  + '|(?<![a-zčćšžđ])(?:proteini|belančevine|ugljeni hidrati|masti|p|uh|ugh|m)\\s*[:=]?\\s*\\d+(?:[.,]\\d+)?\\s*(?:g|gr)?(?![a-zčćšžđ\\d])'
  + '|\\d+(?:[.,]\\d+)?\\s*g\\s*(?:proteina|ugljenih hidrata)(?![a-z])', 'gi')
const withoutValues = (line: string): string => toLatin(line).replace(VALUES, ' ')
/** A line that sums up: it says so, or nothing but values is written in it. A food with its calories next to it stays. */
export const isTotal = (line: string) => TOTAL.test(plain(line)) || (/\d/.test(line) && !/[a-z]{2}/.test(plain(withoutValues(line))))
const MEAL = /^(dorucak|rucak|vecera|uzina|obrok|predobrok|pre treninga|posle treninga|snack|breakfast|lunch|dinner|meal|jutro|uzina \d|obrok \d)/
export const mealLabel = (text: string): string | null => {
  // "Ručak: 150g piletine" is a meal with its foods.
  if (/:\s*\S/.test(text) || WEIGHT.test(toLatin(text))) return null
  const clean = toLatin(text).replace(BULLET, '').replace(/[\s:–—-]+$/, '').trim()
  return MEAL.test(plain(clean)) && words(clean).length <= 4 ? clean : null
}
const DAY_LIMIT = 4
/** A line that only names a day: "PONEDELJAK", "Dan 3". */
const dayOnly = (line: string): number | null => {
  if (plain(line).split(' ').length > DAY_LIMIT || /\d\s*(g|gr|ml|kg)\b/i.test(line)) return null
  const numbered = /^(?:dan|day)\s*([1-7])\b/.exec(plain(line))
  return numbered ? Number(numbered[1]) - 1 : weekdayIn(line)
}

const foodsOf = (cell: string): ReadFood[] => linesOf(cell).filter((l) => !isTotal(l)).flatMap(readFoods)

class Plan {
  days: ReadDay[] = []
  day(weekday: number | null): ReadDay {
    const found = this.days.find((d) => d.weekday === weekday)
    if (found) return found
    const day: ReadDay = { weekday, meals: [] }
    this.days.push(day)
    return day
  }
}

type Column = 'day' | 'meal' | 'food' | 'amount'
const COLUMNS: [Column, RegExp][] = [
  ['day', /^(dan|day)$/], ['meal', /^(obrok|meal)$/], ['food', /^(namirnic[ae]|hrana|food|sastojci|sastojak|naziv)$/], ['amount', /^(kolicina|grama?z?[ae]?|g|gr|grami|amount|kolicina g)$/],
]

/** Whether these cells are the names of columns: "Dan | Obrok | Namirnica | Količina". */
export const isNutritionHeading = (cells: string[]): boolean =>
  cells.some((c) => COLUMNS[2][1].test(plain(c))) && cells.filter((c) => COLUMNS.some(([, p]) => p.test(plain(c)))).length >= 2

function readTable(rows: string[][], plan: Plan, openDay: number | null) {
  // "Dan | Obrok | Namirnica | Količina": a row for each food.
  const head = rows.findIndex(isNutritionHeading)
  if (head >= 0) {
    const at = Object.fromEntries(rows[head].flatMap((c, i) => { const k = COLUMNS.find(([, p]) => p.test(plain(c)))?.[0]; return k ? [[k, i]] : [] })) as Partial<Record<Column, number>>
    const inGrams = /\bg(r|rami|ramaza)?\b/.test(plain(rows[head][at.amount ?? -1] ?? ''))
    let weekday = openDay, meal = ''
    for (const row of rows.slice(head + 1)) {
      const cell = (c: Column) => (at[c] === undefined ? '' : (row[at[c]] ?? '').trim())
      if (cell('day')) weekday = dayOnly(cell('day')) ?? weekday
      if (cell('meal')) meal = cell('meal')
      if (!cell('food') || isTotal(cell('food'))) continue
      const amount = cell('amount')
      const foods = readFoods(`${/^\d+(?:[.,]\d+)?$/.test(amount) && (inGrams || Number(amount) >= 10) ? `${amount}g` : amount} ${cell('food')}`)
      const day = plan.day(weekday)
      const last = day.meals[day.meals.length - 1]
      if (last && last.name === meal) last.foods.push(...foods)
      else day.meals.push({ name: meal, foods })
    }
    return
  }
  const daysIn = (cells: string[]) => cells.map((c) => dayOnly(c))
  // "Ponedeljak | Utorak | …" on top, a meal in each row.
  let top = rows.findIndex((r) => daysIn(r).filter((d) => d !== null).length >= 2)
  if (top < 0) {
    // Only one day: over its meals, or a heading over "Doručak | 3 jaja".
    const one = rows.slice(0, 2).findIndex((r) => daysIn(r).some((d) => d !== null))
    const at = one < 0 ? -1 : daysIn(rows[one]).findIndex((d) => d !== null)
    const under = one < 0 ? '' : rows.slice(one + 1).map((r) => r[at] ?? '').find((c) => c.trim()) ?? ''
    if (under && rows[one].length > 1 && mealLabel(linesOf(under)[0])) return readTable(rows.slice(one + 1), plan, daysIn(rows[one])[at])
    if (under && foodsOf(under).some((f) => f.grams !== null || f.count !== null)) top = one
  }
  if (top >= 0) {
    const columns = daysIn(rows[top])
    for (const row of rows.slice(top + 1)) {
      // Not the number of the row in a picture of a spreadsheet.
      const label = row.find((c, i) => columns[i] === null && /[a-z]{2}/.test(plain(c)))?.trim() ?? ''
      if (isTotal(label)) continue
      const cells = columns.map((d, i) => ({ weekday: d, foods: d === null ? [] : foodsOf(row[i] ?? '') })).filter((c) => c.weekday !== null)
      if (!cells.some((c) => c.foods.length)) continue
      // An empty field keeps its place, so that lunch stays lunch on every day.
      for (const c of cells) plan.day(c.weekday).meals.push({ name: linesOf(label).join(' '), foods: c.foods })
    }
    return
  }
  // Days down the side, meals on top.
  if (rows.filter((r) => dayOnly(r[0] ?? '') !== null).length >= (rows[0].some((c) => mealLabel(c)) ? 1 : 2)) {
    const labels = dayOnly(rows[0][0] ?? '') === null ? rows[0] : []
    for (const row of rows.slice(labels.length ? 1 : 0)) {
      const weekday = dayOnly(row[0] ?? '')
      if (weekday === null) continue
      row.slice(1).forEach((cell, i) => { if (!isTotal(labels[i + 1] ?? '')) plan.day(weekday).meals.push({ name: (labels[i + 1] ?? '').trim(), foods: foodsOf(cell) }) })
    }
    return
  }
  // "Doručak | 3 jaja …", or just foods.
  for (const row of rows.map(joinAmounts)) {
    const label = mealLabel(linesOf(row[0] ?? '')[0] ?? '')
    const day = plan.day(openDay)
    if (label) day.meals.push({ name: label, foods: row.slice(1).flatMap(foodsOf) })
    else for (const cell of row) readLines(linesOf(cell), plan, openDay)
  }
}

/** Plain text: the day, then its meals, then their foods. Returns the day that is still open. */
function readLines(lines: string[], plan: Plan, open: number | null): number | null {
  let weekday = open
  for (const written of lines) {
    if (isTotal(written)) continue
    const line = withoutValues(written).replace(/\(\s*[,;/\s]*\)/g, ' ')
    const day = dayOnly(line)
    if (day !== null) { weekday = day; plan.day(weekday); continue }
    const label = mealLabel(line)
    if (label) { plan.day(weekday).meals.push({ name: label, foods: [] }); continue }
    // "Doručak: 3 jaja, 50g ovsenih"
    const inline = /^([^:\d]{3,25}(?:\s\d)?)\s*:\s*(.+)$/.exec(line)
    if (inline && mealLabel(inline[1])) { plan.day(weekday).meals.push({ name: mealLabel(inline[1])!, foods: readFoods(inline[2]) }); continue }
    const foods = readFoods(line)
    // A long sentence is prose, unless it is a list of foods with their amounts.
    if (line.trim().split(/\s+/).length > 14 && foods.filter((f) => f.grams !== null || f.count !== null).length < 2) continue
    const meals = plan.day(weekday).meals
    if (!meals.length) {
      // A title above the first meal has no amount.
      if (foods.every((f) => f.grams === null && f.count === null)) continue
      meals.push({ name: '', foods: [] })
    }
    meals[meals.length - 1].foods.push(...foods)
  }
  return weekday
}

/** The days of a nutrition plan with their meals, as written; nothing is looked up here. */
export function readNutrition(blocks: Block[]): ReadDay[] {
  const plan = new Plan()
  let open: number | null = null
  for (const block of blocks) {
    if (block.kind === 'text') open = readLines([block.text], plan, open)
    else readTable(block.rows, plan, open)
  }
  const days = plan.days.map((d) => ({ ...d, meals: d.meals.filter((m, i) => m.foods.length || d.meals.slice(i + 1).some((x) => x.foods.length)) })).filter((d) => d.meals.some((m) => m.foods.length))
  // What stands before the first day, next to named days, is a heading and not a plan of its own.
  const named = days.filter((d) => d.weekday !== null)
  return (named.length ? named : days).sort((a, b) => (a.weekday ?? 0) - (b.weekday ?? 0))
}

/** How many lines have a weighed food: whether this is a nutrition plan at all. */
export const nutritionLines = (lines: string[]): number => lines.filter((l) => WEIGHT.test(toLatin(l)) && !readExercises(l)).length
