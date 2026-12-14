import { withName, type Block } from './document'
import { cut, findGrids, textRows, type Box, type Grey } from './imageGrid'
import { layout, wordLines, type SeenWord } from './imageLayout'
import { repair } from './imageText'
import { isNutritionHeading } from './parseNutrition'
import { isTrainingHeading } from './parseTraining'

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

  const grids = findGrids(image)
  if (!grids.length) {
    const words = await read({ x: 0, y: 0, width: image.width, height: image.height })
    onProgress?.(1)
    return { blocks: layout(words, isHeading, (line, row = [], at = 0) => write(line, (text) => note(withName(text, row, at)))), doubtful: [...new Set(doubtful)] }
  }
  const blocks: Block[] = []
  const total = grids.reduce((n, g) => n + g.cells.length, 0)
  let done = 0
  let above = 0
  for (const grid of grids) {
    // The title or the day written right above the table.
    const strip: Box = { x: grid.box.x, y: above, width: grid.box.width, height: Math.max(0, grid.box.y - above - 4) }
    const row = strip.height > 8 ? textRows(image, strip).pop() : undefined
    if (row && strip.height - row.to < (row.to - row.from) * 3 && row.to - row.from < 120) {
      const from = Math.max(0, row.from - 6)
      const title = textOf(await read({ ...strip, y: strip.y + from, height: Math.min(strip.height, row.to + 6) - from }))
      if (title) blocks.push({ kind: 'text', text: title.replace(/\n/g, ' ') })
    }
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
    above = grid.box.y + grid.box.height
  }
  return { blocks, doubtful: [...new Set(doubtful)] }
}
