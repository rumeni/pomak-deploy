import { describe, expect, it } from 'vitest'

import { cut, findGrids, toGrey, toPgm, type Grey } from './imageGrid'
import { layout, type SeenWord } from './imageLayout'
import { repair } from './imageText'
import { readNutrition } from './parseNutrition'
import { readTraining } from './parseTraining'
import { pictureBlocks } from './pictureBlocks'

/** A picture to draw on: `paper` and `ink` are brightnesses. */
function canvas(width: number, height: number, paper = 255, ink = 0) {
  const image: Grey = { width, height, data: new Uint8Array(width * height).fill(paper) }
  const fill = (x: number, y: number, w: number, h: number) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) image.data[j * width + i] = ink }
  return { image, fill }
}
/** A table with its lines at the given places; `without`: pieces of column lines that are left out. */
function table(xs: number[], ys: number[], paper?: number, ink?: number, size: [number, number] = [700, 400]) {
  const c = canvas(...size, paper, ink)
  for (const y of ys) c.fill(xs[0], y, xs[xs.length - 1] - xs[0] + 2, 2)
  for (const x of xs) c.fill(x, ys[0], 2, ys[ys.length - 1] - ys[0] + 2)
  return c
}
const word = (text: string, x: number, y: number, confidence = 95): SeenWord => ({ text, confidence, box: { x, y, width: text.length * 10, height: 20 } })

describe('the table in a picture', () => {
  it('is found by its lines, on white and on black', () => {
    for (const [paper, ink] of [[255, 0], [30, 220], [255, 205]]) {
      const [grid, ...more] = findGrids(table([50, 250, 450, 650], [40, 100, 240, 380], paper, ink).image)
      expect([more.length, grid.rows, grid.columns, grid.cells.length]).toEqual([0, 3, 3, 9])
      expect(grid.cells[4].box.x).toBeGreaterThan(250)
      expect(grid.cells[4].box.x + grid.cells[4].box.width).toBeLessThan(450)
    }
  })
  it('keeps a merged title as one field, and leaves out the lines of the program around it', () => {
    const c = table([100, 300, 500], [80, 140, 300], 255, 0)
    // No column line through the title, and two long toolbar lines above.
    for (let y = 83; y < 139; y++) for (let x = 298; x < 305; x++) c.image.data[y * 700 + x] = 255
    c.fill(0, 20, 700, 2)
    c.fill(0, 50, 700, 2)
    const [grid, ...more] = findGrids(c.image)
    expect([more.length, grid.rows, grid.cells.map((x) => [x.row, x.column])]).toEqual([0, 2, [[0, 0], [1, 0], [1, 1]]])
  })
  it('keeps the outer fields of a picture cropped along the table, or inside them', () => {
    const size = (xs: number[], ys: number[], width: number, height: number) => findGrids(table(xs, ys, 255, 0, [width, height]).image).map((g) => [g.rows, g.columns])
    expect(size([0, 200, 400, 598], [0, 60, 200, 298], 600, 300)).toEqual([[3, 3]])
    expect(size([2, 200, 400, 596], [3, 60, 200, 295], 600, 300)).toEqual([[3, 3]])
    // No outer lines at all: they were cut away.
    const c = canvas(600, 300)
    for (const y of [60, 200]) c.fill(0, y, 600, 2)
    for (const x of [200, 400]) c.fill(x, 0, 2, 300)
    expect(findGrids(c.image).map((g) => [g.rows, g.columns, g.cells.length])).toEqual([[3, 3, 9]])
    // The edge of the picture is not a row of a table that ends before it.
    expect(size([20, 200, 400, 580], [80, 140, 200], 600, 300)).toEqual([[2, 3]])
  })
  it('keeps the rows beside a field merged over them, and no row for an underlined word', () => {
    const { image, fill } = table([50, 200, 450, 650], [40, 100, 160, 220, 280])
    // No line between the second and the third row in the first column; a word is underlined in the last field.
    for (let y = 155; y < 168; y++) for (let x = 54; x < 198; x++) image.data[y * 700 + x] = 255
    fill(480, 255, 120, 2)
    const [grid, ...more] = findGrids(image)
    expect([more.length, grid.rows, grid.columns, grid.cells.length]).toEqual([0, 4, 3, 11])
    expect(grid.cells.filter((c) => c.tall > 1).map((c) => [c.row, c.column, c.tall, c.box.height > 100])).toEqual([[1, 0, 2, true]])
  })
  it('finds two tables one under the other, and none in text', () => {
    const c = canvas(700, 500)
    for (const top of [40, 280]) { for (const y of [top, top + 60, top + 120]) c.fill(50, y, 602, 2); for (const x of [50, 350, 650]) c.fill(x, top, 2, 122) }
    expect(findGrids(c.image).map((g) => [g.rows, g.columns])).toEqual([[2, 2], [2, 2]])
    const letters = canvas(700, 300)
    for (let line = 0; line < 8; line++) for (let i = 0; i < 40; i++) letters.fill(30 + i * 16, 20 + line * 34, 9, 18)
    expect(findGrids(letters.image)).toEqual([])
  })
  it('cuts a part out as dark on white, whatever the colours', () => {
    const c = canvas(100, 60, 40, 230)
    c.fill(30, 20, 10, 10)
    const part = cut(c.image, { x: 20, y: 10, width: 40, height: 30 }, 2, 5)
    expect([part.width, part.height, part.data[0]]).toEqual([90, 70, 255])
    expect(part.data[(5 + 30) * part.width + 5 + 30]).toBeLessThan(60)
    expect(new TextDecoder().decode(toPgm(part).slice(0, 12))).toBe('P5\n90 70\n255')
    expect([...toGrey(new Uint8Array([255, 255, 255, 255, 0, 0, 0, 255]), 2, 1).data]).toEqual([255, 0])
  })
})

describe('a picture without lines', () => {
  it('is text, or a table when empty strips keep its columns apart', () => {
    expect(layout([word('80kg', 200, 11), word('Benč', 10, 10), word('4x8', 100, 12), word('Lat', 10, 50), word('3x10', 70, 50)])).toEqual([{ kind: 'text', text: 'Benč 4x8 80kg' }, { kind: 'text', text: 'Lat 3x10' }])
    const column = (x: number, ...lines: string[]) => lines.map((t, i) => word(t, x, [10, 60, 90, 150, 180][i]))
    expect(layout([...column(10, 'Pon', 'jaja', 'sir', 'riba', 'hleb'), ...column(300, 'Uto', 'ovas', 'med', 'meso', 'sok')])).toEqual([
      { kind: 'table', rows: [['Pon', 'Uto'], ['jaja\nsir', 'ovas\nmed'], ['riba\nhleb', 'meso\nsok']] },
    ])
  })
})

it('evenly spaced lines under the days are meals; with larger gaps the lines between them are one meal', () => {
  const week = (ys: number[], ...lines: [string, string][]) => readNutrition(layout(lines.flatMap(([a, b], i) => [word(a, 10, ys[i]), word(b, 300, ys[i])]))).map((d) => d.meals.map((m) => m.foods.map((f) => f.name)))
  expect(week([10, 40, 70, 100], ['Pon', 'Uto'], ['2 jaja', '50g ovsa'], ['150g mesa', '150g ribe'], ['200g sira', '100g tune'])).toEqual([[['jaja'], ['mesa'], ['sira']], [['ovsa'], ['ribe'], ['tune']]])
  expect(week([10, 60, 90, 150, 180], ['Pon', 'Uto'], ['2 jaja', '50g ovsa'], ['50g sira', '1 banana'], ['150g mesa', '150g ribe'], ['80g pirinča', '100g tune'])).toEqual([[['jaja', 'sira'], ['mesa', 'pirinča']], [['ovsa', 'banana'], ['ribe', 'tune']]])
})

it('days, meals and workouts down the side keep their own lines', () => {
  const put = (step: number, ...lines: string[][]) => layout(lines.flatMap((l, i) => l.flatMap((t, k) => (t ? [word(t, 10 + k * 250, 10 + i * step)] : []))))
  const read = (blocks: ReturnType<typeof layout>) => readNutrition(blocks).map((d) => [d.weekday, ...d.meals.map((m) => [m.name, ...m.foods.map((f) => f.name)])])
  expect(read(put(30, ['Dan', 'Doručak', 'Ručak'], ['Pon', '2 jaja', '150g mesa'], ['Uto', '50g ovsa', '150g ribe'], ['Sre', '1 banana', '100g tune']))).toEqual([
    [0, ['Doručak', 'jaja'], ['Ručak', 'mesa']], [1, ['Doručak', 'ovsa'], ['Ručak', 'ribe']], [2, ['Doručak', 'banana'], ['Ručak', 'tune']],
  ])
  expect(read(put(30, ['Doručak', '2 jaja'], ['', '50g sira'], ['Ručak', '150g mesa'], ['', '80g pirinča']))).toEqual([[null, ['Doručak', 'jaja', 'sira'], ['Ručak', 'mesa', 'pirinča']]])
  expect(readTraining(put(30, ['Push', 'Benč 4x8'], ['', 'Propadanja 3x10'], ['Pull', 'Zgibovi 4x8'], ['', 'Lat 3x10'])).map((w) => [w.name, ...w.exercises.map((e) => e.name)])).toEqual([['Push', 'Benč', 'Propadanja'], ['Pull', 'Zgibovi', 'Lat']])
})

it('names on the left and aligned sets on the right are one list, also without headings', () => {
  const rows: [string, string, string][] = [['Benč', '4x8', '80kg'], ['Čučanj', '3x10', '100kg'], ['Lat', '3x12', '55kg'], ['Plank', '3x30s', '']]
  const words = rows.flatMap(([name, sets, kg], i) => [word(name, 10, 10 + i * 30), word(sets, 300, 10 + i * 30), ...(kg ? [word(kg, 500, 10 + i * 30)] : [])])
  expect(readTraining(layout(words)).flatMap((w) => w.exercises).map((e) => [e.name, e.sets, e.reps?.[0] ?? e.seconds, e.weight])).toEqual([['Benč', 4, 8, 80], ['Čučanj', 3, 10, 100], ['Lat', 3, 12, 55], ['Plank', 3, 30, null]])
  const foods = [['Ručak', ''], ['Piletina', '150g'], ['Pirinač', '80g'], ['Jaja', '2 kom']].flatMap(([name, amount], i) => [word(name, 10, 10 + i * 30), ...(amount ? [word(amount, 300, 10 + i * 30)] : [])])
  expect(readNutrition(layout(foods))[0].meals.map((m) => [m.name, ...m.foods.map((f) => [f.name, f.grams ?? f.count])])).toEqual([['Ručak', ['Piletina', 150], ['Pirinač', 80], ['Jaja', 2]]])
})

it('a long name that goes on in the line below stays one name', () => {
  const list = (ys: number[], ...rows: string[][]) => layout(rows.flatMap((r, i) => r.flatMap((t, k) => (t ? [word(t, 10 + k * 250, ys[i])] : []))), (c) => c.includes('Serije') || c.includes('Količina'))
  const names = (blocks: ReturnType<typeof layout>) => readTraining(blocks).map((w) => [w.name, ...w.exercises.map((e) => `${e.name} ${e.sets}x${e.reps?.[0]}`)])
  const head = ['Vežba', 'Serije', 'Ponavljanja']
  // Evenly spaced: a small letter says it.
  expect(names(list([10, 40, 70, 100, 130], head, ['Bugarski', '4', '10'], ['iskorak', '', ''], ['Benč', '3', '8'], ['Lat', '3', '12']))).toEqual([['', 'Bugarski iskorak 4x10', 'Benč 3x8', 'Lat 3x12']])
  // With more room between the rows, and without headings.
  expect(names(list([10, 60, 85, 135, 185], head, ['Potisak', '4', '10'], ['Arnold', '', ''], ['Benč', '3', '8'], ['Lat', '3', '12']))).toEqual([['', 'Potisak Arnold 4x10', 'Benč 3x8', 'Lat 3x12']])
  expect(names(list([10, 40, 70, 100], ['Bugarski', '4x10'], ['iskorak', ''], ['Benč', '3x8'], ['Lat', '3x12']))).toEqual([['', 'Bugarski iskorak 4x10', 'Benč 3x8', 'Lat 3x12']])
  // A workout between the exercises is not a part of the one above it.
  expect(names(list([10, 40, 70, 100, 130], head, ['Benč', '3', '8'], ['Leđa', '', ''], ['Lat', '3', '12'], ['Zgibovi', '4', '8']))).toEqual([['', 'Benč 3x8'], ['Leđa', 'Lat 3x12', 'Zgibovi 4x8']])
  const foods = list([10, 40, 70, 100, 130], ['Količina', 'Namirnica'], ['150g', 'Pileći'], ['', 'file'], ['80g', 'Pirinač'], ['', 'Salata'])
  expect(readNutrition(foods)[0].meals.flatMap((m) => m.foods.map((f) => f.name))).toEqual(['Pileći file', 'Pirinač', 'Salata'])
})

it('a sign between two words stays, a speck alone does not', () => {
  const sign = (text: string, x: number, y: number): SeenWord => ({ text, confidence: 90, box: { x, y, width: 10, height: 10 } })
  expect(layout([word('200ml', 10, 10), word('mleka', 70, 10), sign('+', 130, 15), word('voda', 150, 10), sign('—', 400, 15), sign('|', 60, 14), word('Benč', 10, 50), word('3x8', 60, 50), sign('-', 94, 55), word('10', 110, 50), sign('+', 300, 200)]))
    .toEqual([{ kind: 'text', text: '200ml mleka + voda' }, { kind: 'text', text: 'Benč 3x8 - 10' }])
})

it('what is read wrong is put right only where it is certain', () => {
  expect(['4x10 Q8', '200m! mleka', '$0g sira', 'l00g mesa', '1O0g mesa', 'PEIAK', 'CEIVRIAK', 'UKUPNU:', '| 2 jaja |', 'Plank 3x30"', 'Plank 3x30”', 'sir "', 'Q10 100mg', 'LL', '—', 'Ručak', 'RUČAK', 'DORUCAK', 'VECERA', 'Rućek', 'Doručsk', 'Lat mašina', 'Sreda', 'sir', 'Fly', 'GHD', 'PB', 'kg', 'l L'].map(repair))
    .toEqual(['4x10 @8', '200ml mleka', '80g sira', '100g mesa', '100g mesa', 'PETAK', 'ČETVRTAK', 'UKUPNO', '2 jaja', 'Plank 3x30"', 'Plank 3x30"', 'sir', 'Q10 100mg', '', '', 'Ručak', 'RUČAK', 'DORUCAK', 'VECERA', 'RUČAK', 'DORUČAK', 'Lat mašina', 'Sreda', 'sir', 'Fly', 'GHD', 'PB', 'kg', ''])
})

it('foods beside a merged day stay apart, and lines beside a merged meal stay its foods', async () => {
  const read = async (...answers: string[]) => {
    const { image, fill } = table([50, 200, 450, 650], [40, 100, 160, 220])
    for (let y = 155; y < 168; y++) for (let x = 54; x < 198; x++) image.data[y * 700 + x] = 255
    for (const [x, y] of [[80, 65], [230, 65], [480, 65], [80, 150], [230, 125], [480, 125], [230, 185], [480, 185]]) fill(x, y, 40, 14)
    return readNutrition((await pictureBlocks(image, async () => [word(answers.shift()!, 0, 0)])).blocks).map((d) => [d.weekday, ...d.meals.map((m) => [m.name, ...m.foods.map((f) => `${f.name} ${f.grams}`)])])
  }
  expect(await read('Obrok', 'Namirnica', 'Količina', 'Ručak', 'Piletina', '150g', 'Pirinač', '80g')).toEqual([[null, ['Ručak', 'Piletina 150', 'Pirinač 80']]])
  expect(await read('Obrok', 'Ponedeljak', 'Utorak', 'Ručak', '150g piletine', '200g lososa', '80g pirinča', '100g krompira')).toEqual([[0, ['Ručak', 'piletine 150', 'pirinča 80']], [1, ['Ručak', 'lososa 200', 'krompira 100']]])
})

it('text under, over and between the tables is read when it is a part of the plan', async () => {
  const read = async (under: number, ...answers: string[]) => {
    const { image, fill } = table([50, 250, 450], [60, 120, 180], 255, 0, [700, 700])
    for (const [x, y] of [[80, 85], [280, 85], [80, 145], [280, 145]]) fill(x, y, 40, 14)
    // A line under the table, longer than it.
    for (let x = 60; x < 560; x += 20) fill(x, under, 14, 14)
    const seen: number[] = []
    const { blocks, doubtful } = await pictureBlocks(image, async (part) => { seen.push(part.width); return [word(answers.shift()!, 0, 0, 70)] })
    return { blocks: blocks.slice(1), doubtful: doubtful.slice(1), wide: seen[4] > seen[0] * 2 }
  }
  const cells = ['Vežba', 'Serije', 'Benč', '4x8']
  expect(await read(205, ...cells, 'Plank 3x30s')).toEqual({ blocks: [{ kind: 'text', text: 'Plank 3x30s' }], doubtful: ['Plank 3x30s'], wide: true })
  // The bar of a program, and something far from the table.
  expect(await read(205, ...cells, 'Page 1 of 3 450 words')).toEqual({ blocks: [], doubtful: [], wide: true })
  expect((await read(600, ...cells)).blocks).toEqual([])
})

it('each field is read on its own, and unsure numbers say what they belong to', async () => {
  const { image, fill } = table([50, 250, 450], [60, 120, 180])
  for (const [x, y] of [[80, 85], [280, 85], [80, 145], [280, 145], [80, 25]]) fill(x, y, 40, 14)
  const answers = ['Push', 'Vežba', 'Kg', 'Benč', '80']
  const read = await pictureBlocks(image, async () => { const text = answers.shift()!; return [word(text, 0, 0, text === '80' ? 55 : 95)] })
  expect(read).toEqual({ blocks: [{ kind: 'text', text: 'Push' }, { kind: 'table', rows: [['Vežba', 'Kg'], ['Benč', '80']] }], doubtful: ['Benč: 80'] })
  // The name can also stand on the right of its amount, with lines around them or without.
  const amounts = ['Količina', 'Namirnica', '80', 'Piletina']
  const drawn = table([50, 250, 450], [60, 120, 180])
  for (const [x, y] of [[80, 85], [280, 85], [80, 145], [280, 145]]) drawn.fill(x, y, 40, 14)
  const left = [...amounts]
  expect((await pictureBlocks(drawn.image, async () => { const text = left.shift()!; return [word(text, 0, 0, text === '80' ? 55 : 95)] })).doubtful).toEqual(['Piletina: 80'])
  const plain = canvas(600, 200)
  plain.fill(10, 10, 40, 14)
  const seen = [...amounts, '150g', 'Pirinač'].map((t, i) => word(t, 10 + (i % 2) * 250, 10 + Math.floor(i / 2) * 30, t === '80' ? 55 : 95))
  expect((await pictureBlocks(plain.image, async () => seen)).doubtful).toEqual(['Piletina: 80'])
})
