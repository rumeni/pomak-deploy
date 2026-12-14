import { isAmount, type Block } from './document'
import type { Box } from './imageGrid'
import { mealLabel } from './parseNutrition'
import { isHeading as isTrainingName, weekdayIn } from './parseTraining'

/** As many meals as a day in the app has. */
const MOST_MEALS = 6

/** A word the recogniser saw, where it stands and how sure it is (0–100). */
export interface SeenWord { text: string; confidence: number; box: Box }

const right = (b: Box) => b.x + b.width
const middle = (b: Box) => b.y + b.height / 2
const median = (values: number[]): number => { const sorted = [...values].sort((a, b) => a - b); return sorted[Math.floor(sorted.length / 2)] ?? 0 }

/** Words standing at the same height, from left to right. */
export function wordLines(words: SeenWord[]): SeenWord[][] {
  const lines: SeenWord[][] = []
  for (const word of [...words].sort((a, b) => middle(a.box) - middle(b.box))) {
    const line = lines.find((l) => { const m = median(l.map((w) => middle(w.box))); return Math.abs(m - middle(word.box)) < Math.max(word.box.height, median(l.map((w) => w.box.height))) * 0.5 })
    if (line) line.push(word)
    else lines.push([word])
  }
  return lines.map((l) => l.sort((a, b) => a.box.x - b.box.x)).sort((a, b) => median(a.map((w) => middle(w.box))) - median(b.map((w) => middle(w.box))))
}

/** Empty strips from top to bottom that split the lines into columns: their middles, left to right. */
function gutters(lines: SeenWord[][], space: number): number[] {
  const from = Math.min(...lines.flat().map((w) => w.box.x)), to = Math.max(...lines.flat().map((w) => right(w.box)))
  const found: number[] = []
  let start: number | null = null
  for (let x = from; x <= to; x++) {
    const taken = lines.some((l) => l.some((w) => w.box.x <= x && right(w.box) >= x))
    if (!taken && start === null) start = x
    if (taken && start !== null) { if (x - start >= space) found.push((start + x) / 2); start = null }
  }
  return found
}

/**
 * A picture without drawn lines: a table when its columns are kept apart by empty strips, otherwise
 * lines of text. `write` makes the text of a line, or of a field: then it also gets its whole row as it was seen. Lines close to each other are one field of a table; a larger gap starts the next row.
 */
export function layout(words: SeenWord[], isHeading: (cells: string[]) => boolean = () => false, write: (line: SeenWord[], row?: string[], at?: number) => string = asSeen): Block[] {
  const real = (w: SeenWord) => /[\p{L}\p{N}]/u.test(w.text)
  const lines = wordLines(words.filter(real))
  if (!lines.length) return []
  const height = median(lines.flat().map((w) => w.box.height))
  // "mleka + voda", "8 - 10": a sign counts when it stands between two words of a line; alone it is a speck.
  for (const sign of words.filter((w) => !real(w) && /^([+@&/=:"'x×–—-]|[xX]\s?)$/.test(w.text.trim()))) {
    for (const line of lines) {
      const first = line[0].box, level = median(line.map((w) => middle(w.box)))
      const at = line.findIndex((w) => w.box.x >= right(sign.box))
      if (Math.abs(middle(sign.box) - level) > height * 0.7 || sign.box.x < first.x || at < 1) continue
      if (sign.box.x - right(line[at - 1].box) < height * 1.6 && line[at].box.x - right(sign.box) < height * 1.6) { line.splice(at, 0, sign); break }
    }
  }
  const asText = (l: SeenWord[][]): Block[] => l.map((line): Block => ({ kind: 'text', text: write(line) })).filter((b) => b.kind === 'table' || b.text)
  // A title or a note across the columns must not hide them: the longest run of lines with columns counts.
  let best: { from: number; to: number; at: number[] } | null = null
  for (let from = 0; from < lines.length; from++) {
    for (let to = lines.length; to >= from + 3; to--) {
      if (best && to - from <= best.to - best.from) break
      const part = lines.slice(from, to)
      const at = gutters(part, height * 1.6)
      // Every column has something in most of the rows it could have.
      const used = [...at, Infinity].map((end, i) => part.filter((l) => l.some((w) => middleX(w) < end && middleX(w) > (at[i - 1] ?? -Infinity))).length)
      if (at.length && used.every((n) => n >= Math.max(2, part.length * 0.4))) { best = { from, to, at }; break }
    }
  }
  if (!best || best.to - best.from < lines.length * 0.5) return asText(lines)
  const { from, to, at } = best
  const part = lines.slice(from, to)
  const cells = part.map((line) => [...at, Infinity].map((end, i) => line.filter((w) => middleX(w) < end && middleX(w) > (at[i - 1] ?? -Infinity)))).map((line) => { const row = line.map(asSeen); return line.map((cell, k) => (cell.length ? write(cell, row, k) : '')) })
  const tops = part.map((l) => median(l.map((w) => middle(w.box))))
  // The usual step from line to line inside a field: among the smaller ones.
  const steps = tops.slice(1).map((t, i) => t - tops[i]).sort((a, b) => a - b)
  const pitch = steps[Math.floor(steps.length / 4)]
  // Under "Vežba | Set | Rep" every line is a row of its own.
  // So it is where a column only says how much of what stands on its left: "Benč | 4x8".
  const amounts = at.some((_, k) => { const filled = cells.map((c) => c[k + 1]).filter(Boolean); return filled.length >= 2 && filled.filter(isAmount).length >= filled.length * 0.6 })
  // Under the days of a week evenly spaced lines are its meals, one line each: a week with a single meal
  // a day is not a plan. More lines than meals can only be the foods of one.
  const under = cells.length - 1
  const meals = cells[0].filter((c) => weekdayIn(c) !== null).length >= 2 && under > 1 && under <= MOST_MEALS
    && tops.slice(2).every((t, i) => t - tops[i + 1] <= pitch * 1.5)
  const listed = amounts || meals || cells.some(isHeading)
  // Days, meals or workouts down the side: each of them begins a row, and lines without one belong to it.
  const isName = (cell: string) => !!cell && (isTrainingName(cell) || mealLabel(cell) !== null)
  const side = cells.filter((c) => isName(c[0])).length >= 2
  // In a list a long name goes on in the line below: closer to it than the next row, or with a small letter.
  const head = cells.findIndex(isHeading), list = amounts || head >= 0
  const full = cells.map((c, i) => i > head && c.some(isAmount))
  const step = median(tops.slice(1).map((t, i) => t - tops[i]).filter((_, i) => full[i + 1]))
  const capital = cells.filter((c, i) => full[i] && /^\p{Lu}/u.test(c.find((x) => /^\p{L}{2}/u.test(x)) ?? '')).length > full.filter(Boolean).length / 2
  const goesOn = (line: string[], i: number): boolean => {
    if (!list || i - 1 <= head || full[i] || !rows[rows.length - 1].some(isAmount)) return false
    if (!line.every((c, k) => !c || (rows[rows.length - 1][k] && !isAmount(rows[rows.length - 1][k])))) return false
    const gap = tops[i] - tops[i - 1]
    return gap < step * 0.8 || (capital && gap < step * 1.2 && line.every((c) => !c || /^[\p{Ll}(]/u.test(c)))
  }
  const begins = (line: string[], i: number): boolean => {
    if (listed || i === 0) return true
    const gap = tops[i] - tops[i - 1] > pitch * 1.5
    if (!side) return i === 1 || gap
    return gap || (!!line[0] && (!!rows[rows.length - 1][0] || i === 1)) || (i === 1 && !isName(cells[0][0]))
  }
  const rows: string[][] = []
  cells.forEach((line, i) => {
    if (goesOn(line, i)) rows[rows.length - 1] = rows[rows.length - 1].map((c, k) => [c, line[k]].filter(Boolean).join(' '))
    else if (begins(line, i)) rows.push([...line])
    else rows[rows.length - 1] = rows[rows.length - 1].map((c, k) => [c, line[k]].filter(Boolean).join('\n'))
  })
  return [...asText(lines.slice(0, from)), { kind: 'table', rows }, ...asText(lines.slice(to))]
}

const asSeen = (line: SeenWord[]) => line.map((w) => w.text).join(' ')
const middleX = (w: SeenWord) => w.box.x + w.box.width / 2
