import type { Block } from './document'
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
  /** A line as text; `about` says what a number alone in its field belongs to. */
  const write = (line: SeenWord[], about = ''): string => {
    const text = repair(line.map((w) => w.text).join(' '))
    if (text && line.some((w) => /[\d$]/.test(w.text) && w.confidence < SURE)) doubtful.push(about && !/\p{L}/u.test(text) ? `${about}: ${text}` : text)
    return text
  }
  const textOf = (words: SeenWord[], about?: string): string => wordLines(words.filter((w) => w.text.trim())).map((line) => write(line, about)).filter(Boolean).join('\n')

  const grids = findGrids(image)
  if (!grids.length) {
    const words = await read({ x: 0, y: 0, width: image.width, height: image.height })
    onProgress?.(1)
    return { blocks: layout(words, isHeading, (line) => write(line)), doubtful: [...new Set(doubtful)] }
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
    for (const cell of grid.cells) {
      rows[cell.row][cell.column] = textOf(await read(cell.box), rows[cell.row].find((c) => /\p{L}/u.test(c)))
      onProgress?.(++done / total)
    }
    const filled = rows.filter((r) => r.some(Boolean))
    if (filled.length) blocks.push({ kind: 'table', rows: filled })
    above = grid.box.y + grid.box.height
  }
  return { blocks, doubtful: [...new Set(doubtful)] }
}
