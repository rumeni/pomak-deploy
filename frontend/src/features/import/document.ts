import { plain } from './words'

/** What was read from a file or pasted: lines of text and tables, in their order. */
export type Block = { kind: 'text'; text: string } | { kind: 'table'; rows: string[][] }

/** A cell can have several lines. */
export const linesOf = (text: string): string[] => text.split(/\r?\n|\r/).map((l) => l.replace(/[ \t ]+/g, ' ').trim()).filter(Boolean)

const trimRows = (rows: string[][]): string[][] => rows.filter((r) => r.some((c) => c.trim()))

export function tableBlock(rows: string[][]): Block[] {
  const kept = trimRows(rows)
  return kept.length ? [{ kind: 'table', rows: kept }] : []
}

const UNITS = /\b(x|kg|g|gr|ml|dl|l|s|sek|sec|min|rpe|rir|kom|komad|komada|do|otkaz|otkaza|max|amrap|pon|ponavljanja|ser|serija|serije|sets?|reps?)\b/g
/** "4x8", "150g", "80 kg": how much, without saying of what. */
export const isAmount = (text: string): boolean => /\d/.test(text) && !/[a-z]/.test(plain(text).replace(/\d+/g, ' ').replace(UNITS, ' '))

/** An amount with the name it belongs to, from the other fields of its row: the nearest one on its left, else on its right. */
export function withName(text: string, row: string[], at: number): string {
  const name = isAmount(text) && [...row.slice(0, at).reverse(), ...row.slice(at + 1)].find((c) => /\p{L}{2}/u.test(c) && !isAmount(c))
  return name ? `${linesOf(name).join(' ')}: ${text}` : text
}

/** "Benč | 4x8 | 80kg" without headings is one line: amounts join the name on their left, line by line. */
export function joinAmounts(row: string[]): string[] {
  const joined: string[] = []
  for (const cell of row) {
    const lines = linesOf(cell), last = linesOf(joined[joined.length - 1] ?? '')
    if (lines.length && lines.length === last.length && lines.every(isAmount) && last.every((l) => /\p{L}{2}/u.test(l))) joined[joined.length - 1] = last.map((l, i) => `${l} ${lines[i]}`).join('\n')
    else joined.push(cell)
  }
  return joined
}

/** CSV or cells copied from a spreadsheet, with quotes and line breaks inside them. */
export function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = [['']]
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    const row = rows[rows.length - 1]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { row[row.length - 1] += '"'; i++ }
      else if (c === '"') quoted = false
      else row[row.length - 1] += c
    } else if (c === '"' && !row[row.length - 1].trim()) { row[row.length - 1] = ''; quoted = true }
    else if (c === delimiter) row.push('')
    else if (c === '\n') rows.push([''])
    else if (c !== '\r') row[row.length - 1] += c
  }
  return rows
}

/** The separator that splits most lines into the same number of cells. */
function delimiterOf(text: string, candidates: string[]): string | null {
  const lines = text.split('\n').filter((l) => l.trim()).slice(0, 30)
  let best: { d: string; score: number } | null = null
  for (const d of candidates) {
    const counts = lines.map((l) => l.split(d).length - 1)
    const score = counts.filter((n) => n > 0).length
    if (score >= Math.max(2, lines.length * 0.5) && (!best || score > best.score)) best = { d, score }
  }
  return best?.d ?? null
}

export function csvBlocks(text: string): Block[] {
  const delimiter = delimiterOf(text, [';', '\t', ','])
  return delimiter ? tableBlock(parseDelimited(text, delimiter)) : textBlocks(text)
}

/** Typed or pasted text; tabs between columns make it a table. */
export function textBlocks(text: string): Block[] {
  if (delimiterOf(text, ['\t'])) return tableBlock(parseDelimited(text, '\t'))
  // Spaces inside a line are kept: they hold the columns of a table typed in Notepad.
  return text.split(/\r?\n|\r/).filter((l) => l.trim()).map((l) => ({ kind: 'text', text: l.replace(/[ \t]/g, ' ').trimEnd() }))
}

/** A table or text copied from Word, Excel or a web page, read from what the browser puts on the clipboard. */
export function htmlBlocks(html: string): Block[] {
  const body = new DOMParser().parseFromString(html, 'text/html').body
  body.querySelectorAll('style, script').forEach((e) => e.remove())
  const text = (node: Element) => {
    const copy = node.cloneNode(true) as Element
    copy.querySelectorAll('br').forEach((e) => e.replaceWith('\n'))
    copy.querySelectorAll('p, div, li').forEach((e) => e.append('\n'))
    return (copy.textContent ?? '').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n')
  }
  const blocks: Block[] = []
  const walk = (parent: Element) => {
    for (const child of parent.children) {
      if (child.tagName === 'TABLE') {
        blocks.push(...tableBlock([...child.querySelectorAll('tr')].map((tr) => [...tr.children].flatMap((td) => [text(td), ...Array<string>(Math.min(30, Math.max(0, (Number(td.getAttribute('colspan')) || 1) - 1))).fill('')]))))
      } else if (child.querySelector('table')) walk(child)
      else blocks.push(...linesOf(text(child)).map((line): Block => ({ kind: 'text', text: line })))
    }
  }
  walk(body)
  return blocks
}

/** Every line of the document, tables read row by row. */
export const allLines = (blocks: Block[]): string[] => blocks.flatMap((b) => (b.kind === 'text' ? [b.text] : b.rows.flatMap((r) => r.flatMap(linesOf))))
