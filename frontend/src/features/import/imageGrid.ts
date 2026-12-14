/**
 * Finding a table in a picture by its lines, so that each field is read on its own and days or workouts
 * are never mixed up. Plain arithmetic on pixels: the same picture always gives the same table.
 */

/** Brightness of a picture, 0 black to 255 white. */
export interface Grey { width: number; height: number; data: Uint8Array }

export function toGrey(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): Grey {
  const data = new Uint8Array(width * height)
  for (let i = 0, j = 0; i < data.length; i++, j += 4) data[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8
  return { width, height, data }
}

export interface Box { x: number; y: number; width: number; height: number }

/** The brightness most of a part has: its background. */
export function background(image: Grey, box: Box): number {
  const counts = new Uint32Array(256)
  const step = Math.max(1, Math.floor(Math.sqrt((box.width * box.height) / 20_000)))
  let total = 0
  for (let y = box.y; y < box.y + box.height; y += step) for (let x = box.x; x < box.x + box.width; x += step) { counts[image.data[y * image.width + x]]++; total++ }
  let sum = 0
  for (let v = 0; v < 256; v++) { sum += counts[v]; if (sum * 2 >= total) return v }
  return 255
}

/** A straight line: where it is (`at`), and from where to where it goes. */
interface Line { at: number; from: number; to: number }

const CONTRAST = 18
/** How far on both sides of a line the picture is something else. */
const REACH = 4

/** Thin straight lines that are darker or lighter than what is on both sides of them. */
function lines(image: Grey, horizontal: boolean): Line[] {
  const { width, height, data } = image
  const [length, across] = horizontal ? [width, height] : [height, width]
  const [along, over] = horizontal ? [1, width] : [width, 1]
  const shortest = Math.max(40, Math.round(Math.min(width, height) * 0.03))
  // Wider than a speck on a line, narrower than the space between letters.
  const gap = 2
  const found: Line[] = []
  // Beyond the edge of a cropped picture there is more of its background.
  const paper = background(image, { x: 0, y: 0, width, height })
  for (let a = 0; a < across; a++) {
    let start = -1, last = -1
    const close = () => { if (start >= 0 && last - start >= shortest) found.push({ at: a, from: start, to: last }); start = -1 }
    for (let i = 0; i < length; i++) {
      const p = a * over + i * along
      const here = data[p], before = here - (a >= REACH ? data[p - REACH * over] : paper), after = here - (a + REACH < across ? data[p + REACH * over] : paper)
      if ((before > CONTRAST && after > CONTRAST) || (before < -CONTRAST && after < -CONTRAST)) { if (start < 0) start = i; last = i }
      else if (start >= 0 && i - last > gap) close()
    }
    close()
  }
  return found
}

interface Joined {
  at: number
  parts: Line[]
  /** Not drawn: the edge of the picture. */
  edge?: boolean
}
/** Pieces of one line, seen in neighbouring pixel rows or broken by letters, as one. */
function joined(pieces: Line[], near: number): Joined[] {
  const groups: Joined[] = []
  for (const piece of [...pieces].sort((a, b) => a.at - b.at)) {
    const last = groups[groups.length - 1]
    if (last && piece.at - last.parts[last.parts.length - 1].at <= near) last.parts.push(piece)
    else groups.push({ at: piece.at, parts: [piece] })
  }
  for (const g of groups) g.at = Math.round(g.parts.reduce((s, p) => s + p.at * (p.to - p.from), 0) / g.parts.reduce((s, p) => s + p.to - p.from, 0))
  return groups
}

const covered = (parts: Line[], from: number, to: number): number => {
  const inside = parts.map((p) => [Math.max(p.from, from), Math.min(p.to, to)]).filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0])
  let sum = 0, end = from
  for (const [a, b] of inside) { if (b > end) { sum += b - Math.max(a, end); end = b } }
  return sum / Math.max(1, to - from)
}

/** `tall`: over how many rows a merged field goes. */
export interface GridCell { row: number; column: number; tall: number; box: Box }
export interface Grid { box: Box; rows: number; columns: number; cells: GridCell[] }

/** From where to where a line goes, over its small breaks. */
function span(parts: Line[], gap: number): { from: number; to: number } {
  const sorted = [...parts].sort((a, b) => a.from - b.from)
  let best = { from: 0, to: 0 }, now = { from: sorted[0].from, to: sorted[0].to }
  const keep = () => { if (now.to - now.from > best.to - best.from) best = now }
  for (const p of sorted.slice(1)) {
    if (p.from - now.to <= gap) now = { from: now.from, to: Math.max(now.to, p.to) }
    else { keep(); now = { from: p.from, to: p.to } }
  }
  keep()
  return best
}

/**
 * The tables drawn in a picture, from top to bottom. Lines of one table begin and end at the same
 * place, which keeps the toolbars of a program around it out. Merged fields are one.
 */
export function findGrids(image: Grey): Grid[] {
  const near = Math.max(3, Math.round(Math.min(image.width, image.height) / 250))
  const alike = near * 4 + Math.round(image.width * 0.01)
  // A picture cropped along the table, or inside its outer fields, ends where the table does: its edges are lines too.
  const framed = (found: Joined[], at: number, to: number): Joined[] => [
    ...(found.some((l) => l.at <= alike) ? [] : [{ at: 0, parts: [{ at: 0, from: 0, to }], edge: true }]), ...found,
    ...(found.some((l) => l.at >= at - alike) ? [] : [{ at, parts: [{ at, from: 0, to }], edge: true }]),
  ]
  const across = joined(lines(image, true), near)
  const horizontal = framed(across.filter((h) => { const s = span(h.parts, near * 4); return s.to - s.from > image.width * 0.15 }), image.height - 1, image.width - 1)
    .map((g) => ({ ...g, ...span(g.parts, near * 4) }))
  const vertical = framed(joined(lines(image, false), near), image.width - 1, image.height - 1)
  const groups: (typeof horizontal)[] = []
  for (const line of horizontal) {
    const group = groups.find((g) => Math.abs(g[0].from - line.from) <= alike && Math.abs(g[0].to - line.to) <= alike)
    if (group) group.push(line)
    else groups.push([line])
  }
  const grids: Grid[] = []
  for (const group of groups) {
    // Two tables of the same width, one under the other, are apart where no column line joins their rows.
    let rows: typeof horizontal = []
    const close = () => { const grid = rows.length > 1 && gridOf(rows, across, vertical, near); if (grid) grids.push(grid); rows = [] }
    for (const line of group) {
      const above = rows[rows.length - 1]
      // The edge of the picture joins nothing by itself.
      const joins = (v: Joined) => !(v.edge && (line.edge || above.edge)) && v.at > line.from - alike && v.at < line.to + alike && covered(v.parts, above.at, line.at) > 0.8
      if (above && !vertical.some(joins)) close()
      rows.push(line)
    }
    close()
  }
  return grids.filter((g) => g.cells.length > 1).sort((a, b) => b.box.width * b.box.height - a.box.width * a.box.height)
    .filter((g, i, all) => !all.slice(0, i).some((big) => g.box.y < big.box.y + big.box.height && big.box.y < g.box.y + g.box.height && g.box.x < big.box.x + big.box.width && big.box.x < g.box.x + g.box.width))
    .sort((a, b) => a.box.y - b.box.y)
}

/** `across` are the lines from side to side, `all` also those that only divide the fields beside a merged one. */
function gridOf(across: { at: number; from: number; to: number }[], all: Joined[], vertical: Joined[], near: number): Grid | null {
  const left = Math.min(...across.map((h) => h.from)) - near * 3, right = Math.max(...across.map((h) => h.to)) + near * 3
  // A column line runs along at least one whole row.
  const down = vertical.filter((v) => v.at >= left && v.at <= right && across.slice(1).some((h, i) => covered(v.parts, across[i].at, h.at) > 0.8))
  if (down.length < 2) return null
  const xs = down.map((v) => v.at)
  // A divider fills a column from line to line; an underlined word does not.
  const divides = (h: Joined, from: number, to: number) => covered(h.parts, xs[from] + near, xs[to] - near) > 0.95
  const inner = all.filter((h) => h.at > across[0].at && h.at < across[across.length - 1].at && across.every((a) => Math.abs(a.at - h.at) > 2 * near + 8) && xs.slice(1).some((x, i) => x - xs[i] > 2 * near + 8 && divides(h, i, i + 1)))
  const levels: { at: number; part?: Joined }[] = [...across.map((h) => ({ at: h.at })), ...inner.map((part) => ({ at: part.at, part }))].sort((a, b) => a.at - b.at)
  const ys = levels.map((l) => l.at)
  const cells: GridCell[] = []
  const taken = ys.map(() => new Set<number>())
  for (let row = 0; row < ys.length - 1; row++) {
    for (let column = 0; column < xs.length - 1; column++) {
      if (taken[row].has(column)) continue
      let end = column + 1
      while (end < xs.length - 1 && covered(down[end].parts, ys[row] + near, ys[row + 1] - near) < 0.5) end++
      let bottom = row + 1
      for (let part = levels[bottom].part; part && !divides(part, column, end); part = levels[bottom].part) bottom++
      for (let r = row; r < bottom; r++) for (let c = column; c < end; c++) taken[r].add(c)
      cells.push({ row, column, tall: bottom - row, box: { x: xs[column] + near, y: ys[row] + near, width: xs[end] - xs[column] - 2 * near, height: ys[bottom] - ys[row] - 2 * near } })
      column = end - 1
    }
  }
  return {
    box: { x: xs[0], y: ys[0], width: xs[xs.length - 1] - xs[0], height: ys[ys.length - 1] - ys[0] }, rows: ys.length - 1, columns: xs.length - 1,
    cells: cells.filter((c) => c.box.width > 8 && c.box.height > 8),
  }
}

/** A part of the picture as dark letters on white, `scale` times bigger, with a margin around it. */
export function cut(image: Grey, box: Box, scale: number, margin = 12): Grey {
  const paper = background(image, box)
  const dark = paper < 128
  const width = Math.round(box.width * scale) + 2 * margin, height = Math.round(box.height * scale) + 2 * margin
  const data = new Uint8Array(width * height).fill(255)
  // The background becomes pure white, whatever its colour was.
  const spread = dark ? 255 - paper : paper
  for (let y = 0; y < height - 2 * margin; y++) {
    const fy = Math.min(box.height - 1, y / scale), y0 = Math.floor(fy), y1 = Math.min(box.height - 1, y0 + 1), wy = fy - y0
    for (let x = 0; x < width - 2 * margin; x++) {
      const fx = Math.min(box.width - 1, x / scale), x0 = Math.floor(fx), x1 = Math.min(box.width - 1, x0 + 1), wx = fx - x0
      const at = (px: number, py: number) => image.data[(box.y + py) * image.width + box.x + px]
      const value = (at(x0, y0) * (1 - wx) + at(x1, y0) * wx) * (1 - wy) + (at(x0, y1) * (1 - wx) + at(x1, y1) * wx) * wy
      const ink = dark ? value - paper : paper - value
      data[(y + margin) * width + x + margin] = 255 - Math.max(0, Math.min(255, (ink * 255) / Math.max(40, spread)))
    }
  }
  return { width, height, data }
}

/** Rows of text in a part: where each begins and ends, by where there is ink. */
export function textRows(image: Grey, box: Box): { from: number; to: number }[] {
  const paper = background(image, box)
  const rows: { from: number; to: number }[] = []
  let start = -1
  for (let y = 0; y <= box.height; y++) {
    let ink = 0
    if (y < box.height) for (let x = 0; x < box.width; x++) if (Math.abs(image.data[(box.y + y) * image.width + box.x + x] - paper) > 60) ink++
    if (ink > 1) { if (start < 0) start = y } else if (start >= 0) { if (y - start >= 5) rows.push({ from: start, to: y }); start = -1 }
  }
  return rows
}

/** A part made wider for as long as there is ink beside it: the text under a table can be longer than the table. */
export function widened(image: Grey, box: Box, gap: number): Box {
  const paper = background(image, box)
  const ink = (x: number) => { for (let y = box.y; y < box.y + box.height; y++) if (Math.abs(image.data[y * image.width + x] - paper) > 60) return true; return false }
  let from = box.x, to = box.x + box.width
  for (let x = from - 1; x >= 0 && from - x <= gap; x--) if (ink(x)) from = x
  for (let x = to; x < image.width && x - to < gap; x++) if (ink(x)) to = x + 1
  from = Math.max(0, from - 6); to = Math.min(image.width, to + 6)
  return { ...box, x: from, width: to - from }
}

/** PGM, the simplest picture format there is; the recogniser reads it directly. */
export function toPgm({ width, height, data }: Grey): Uint8Array {
  const head = new TextEncoder().encode(`P5\n${width} ${height}\n255\n`)
  const file = new Uint8Array(head.length + data.length)
  file.set(head)
  file.set(data, head.length)
  return file
}
