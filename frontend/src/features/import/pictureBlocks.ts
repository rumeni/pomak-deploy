import { withName, type Block } from './document'
import { cut, findGrids, textRows, widened, type Box, type Grey, type Grid } from './imageGrid'
import { layout, wordLines, type SeenWord } from './imageLayout'
import { repair } from './imageText'
import { isNutritionHeading, readNutrition } from './parseNutrition'
import { isTrainingHeading, readTraining } from './parseTraining'

/** Reads the words of a small picture: dark letters on white. */
export type Recogniser = (image: Grey) => Promise<SeenWord[]>

export interface PictureText {
  blocks: Block[]
  /** Lines whose numbers were hard to read: to be compared with the picture. */
  doubtful: string[]
}

/** The height the recogniser reads best. */
const LETTERS = 36
const SURE = 80
const isHeading = (cells: string[]) => isTrainingHeading(cells) || isNutritionHeading(cells)

/** Exercises with their sets, or foods with their weight or under their meal. The bars of a program on the screen have none. */
const isPlan = (blocks: Block[]): boolean => readTraining(blocks).length > 0 || readNutrition(blocks).some((d) => d.meals.some((m) => m.foods.some((f) => f.grams !== null || m.name)))

/** What is written in a picture, each field of a drawn table read on its own. */
export async function pictureBlocks(image: Grey, recognise: Recogniser, onProgress?: (share: number) => void): Promise<PictureText> {
  const doubtful: string[] = []
  const read = async (box: Box): Promise<SeenWord[]> => {
    const heights = textRows(image, box).map((r) => r.to - r.from).sort((a, b) => a - b)
    if (!heights.length) return []
    const scale = Math.max(1, Math.min(4, LETTERS / heights[Math.floor(heights.length / 2)], 3600 / box.width))
    return recognise(cut(image, box, scale))
  }
  /** A line as text; `doubt` is told when its numbers were hard to read. */
  const write = (line: SeenWord[], doubt: (text: string) => void): string => {
    const text = repair(line.map((w) => w.text).join(' '))
    if (text && line.some((w) => /[\d$]/.test(w.text) && w.confidence < SURE)) doubt(text)
    return text
  }
  const note = (text: string) => { doubtful.push(text) }
  const textOf = (words: SeenWord[], doubt = note): string => wordLines(words.filter((w) => w.text.trim())).map((line) => write(line, doubt)).filter(Boolean).join('\n')

  const free = (words: SeenWord[], doubt = note): Block[] => layout(words, isHeading, (line, row = [], at = 0) => write(line, (text) => doubt(withName(text, row, at))))

  const grids = findGrids(image)
  if (!grids.length) {
    const words = await read({ x: 0, y: 0, width: image.width, height: image.height })
    onProgress?.(1)
    return { blocks: free(words), doubtful: [...new Set(doubtful)] }
  }
  const blocks: Block[] = []
  const total = grids.reduce((n, g) => n + g.cells.length, 0)
  let done = 0
  /** How high the letters of a table are. */
  const letters = (grid: Grid): number => { const heights = grid.cells.slice(0, 20).flatMap((c) => textRows(image, c.box)).map((r) => r.to - r.from).sort((a, b) => a - b); return heights[Math.floor(heights.length / 2)] ?? 0 }
  /** The text between two tables, above the first or under the last: the lines that go on from a table, as long as they are a part of the plan. */
  const around = async (over: Grid | undefined, under: Grid | undefined) => {
    const beside = (under ?? over)!.box
    const top = over ? over.box.y + over.box.height + 4 : 0
    const strip: Box = { x: beside.x, y: top, width: beside.width, height: Math.max(0, (under ? under.box.y - 4 : image.height) - top) }
    const lines = strip.height > 8 ? textRows(image, strip) : []
    const part = (rows: typeof lines): Box => {
      const from = Math.max(0, rows[0].from - 6), to = Math.min(strip.height, rows[rows.length - 1].to + 6)
      return widened(image, { ...strip, y: strip.y + from, height: to - from }, (rows[0].to - rows[0].from) * 2)
    }
    // The title or the day written right above the table.
    const last = under && lines[lines.length - 1]
    const title = last && strip.height - last.to < (last.to - last.from) * 3 && last.to - last.from < 120 ? last : null
    if (title) lines.pop()
    const follow = (grid: Grid | undefined, rows: typeof lines, distance: (i: number) => number): number => {
      const high = grid ? letters(grid) : 0
      let n = 0
      while (n < rows.length && distance(n) <= high * 5 && rows[n].to - rows[n].from <= high * 3) n++
      return n
    }
    const down = follow(over, lines, (i) => lines[i].from - (i ? lines[i - 1].to : 0))
    const back = [...lines].reverse()
    const up = follow(under, back, (i) => (i ? back[i - 1].from : title?.from ?? strip.height) - back[i].to)
    const parts = down + up >= lines.length ? [lines] : [lines.slice(0, down), lines.slice(lines.length - up)]
    for (const rows of parts) {
      if (!rows.length) continue
      const unsure: string[] = []
      const text = free(await read(part(rows)), (line) => { unsure.push(line) })
      if (isPlan(text)) { blocks.push(...text); unsure.forEach(note) }
    }
    const name = title && textOf(await read(part([title])))
    if (name) blocks.push({ kind: 'text', text: name.replace(/\n/g, ' ') })
  }
  let over: Grid | undefined
  for (const grid of grids) {
    await around(over, grid)
    const rows = Array.from({ length: grid.rows }, () => Array<string>(grid.columns).fill(''))
    // What a number belongs to is known when the whole row is read: "80 | Piletina".
    const unsure: { text: string; row: number; column: number }[] = []
    for (const { box, row, column } of grid.cells) {
      rows[row][column] = textOf(await read(box), (text) => unsure.push({ text, row, column }))
      onProgress?.(++done / total)
    }
    for (const { text, row, column } of unsure) note(withName(text, rows[row], column))
    // Under "Dan | Namirnica | Količina" every row is a food. Otherwise the rows beside a merged day or meal are the lines of its one row.
    if (!rows.some(isHeading)) {
      for (const { row, column, tall } of grid.cells) {
        if (column > 0 || tall < 2) continue
        rows[row] = rows[row].map((_, c) => rows.slice(row, row + tall).map((r) => r[c]).filter(Boolean).join('\n'))
        rows.fill([], row + 1, row + tall)
      }
    }
    const filled = rows.filter((r) => r.some(Boolean))
    if (filled.length) blocks.push({ kind: 'table', rows: filled })
    over = grid
  }
  await around(over, undefined)
  return { blocks, doubtful: [...new Set(doubtful)] }
}
