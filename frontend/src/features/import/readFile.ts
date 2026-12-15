import { unzip, type Unzipped } from 'fflate'

import { csvBlocks, tableBlock, textBlocks, type Block } from './document'

export type ReadProblem = 'tooBig' | 'oldOffice' | 'unsupported' | 'broken' | 'empty' | 'reader'
export class ReadError extends Error {
  readonly problem: ReadProblem
  constructor(problem: ReadProblem) { super(problem); this.problem = problem }
}

const MAX_FILE = 10 * 1024 * 1024
/** A small file can unpack into an enormous one. */
const MAX_PART = 30 * 1024 * 1024
/** What the file picker offers. */
export const ACCEPTED = '.docx,.xlsx,.xlsm,.csv,.txt,image/*'

/** Reads a Word, Excel, CSV or text file on this device; nothing is sent anywhere. */
export async function readPlanFile(file: File): Promise<Block[]> {
  if (file.size > MAX_FILE) throw new ReadError('tooBig')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const extension = file.name.toLowerCase().split('.').pop() ?? ''
  // By what is in it: a phone can give a file without its extension.
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new ReadError('oldOffice')
  let blocks: Block[]
  if (zip) blocks = await officeBlocks(bytes)
  else if (['csv', 'txt', 'tsv'].includes(extension) || file.type.startsWith('text/')) blocks = extension === 'csv' ? csvBlocks(decode(bytes)) : textBlocks(decode(bytes))
  else throw new ReadError('unsupported')
  if (!blocks.length) throw new ReadError('empty')
  return blocks
}

/** UTF-8, UTF-16 with a mark, or the old Windows encoding for our letters. */
function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { return new TextDecoder('windows-1250').decode(bytes) }
}

async function officeBlocks(bytes: Uint8Array): Promise<Block[]> {
  const wanted = /^(word\/document\.xml|xl\/(workbook|sharedStrings|styles)\.xml|xl\/_rels\/workbook\.xml\.rels|xl\/worksheets\/[^/]+\.xml)$/
  let files: Unzipped
  try {
    files = await new Promise((resolve, reject) => {
      unzip(bytes, { filter: (f) => {
        if (!wanted.test(f.name)) return false
        if (f.originalSize > MAX_PART) throw new ReadError('tooBig')
        return true
      } }, (error, data) => (error ? reject(error) : resolve(data)))
    })
  } catch (error) { throw error instanceof ReadError ? error : new ReadError('broken') }
  const xml = (name: string) => {
    if (!files[name]) return null
    const doc = new DOMParser().parseFromString(new TextDecoder().decode(files[name]), 'application/xml')
    if (doc.getElementsByTagName('parsererror').length) throw new ReadError('broken')
    return doc
  }
  const word = xml('word/document.xml')
  if (word) return wordBlocks(word)
  const book = xml('xl/workbook.xml')
  if (book) return excelBlocks(book, xml)
  throw new ReadError('unsupported')
}

/* ---------- Word ---------- */

/** The name without its prefix: "w:tbl" is "tbl". */
const tag = (node: Element | Attr): string => node.localName.split(':').pop()!
const children = (node: Element, name: string) => [...node.children].filter((c) => tag(c) === name)
const all = (node: Document | Element | null | undefined, name: string): Element[] => (node ? [...node.getElementsByTagName('*')].filter((c) => tag(c) === name) : [])
const attribute = (node: Element | undefined, name: string) => [...(node?.attributes ?? [])].find((a) => tag(a) === name)?.value

function paragraphText(node: Element): string {
  let text = ''
  for (const child of node.children) {
    if (tag(child) === 't') text += child.textContent ?? ''
    else if (tag(child) === 'tab') text += '\t'
    else if (tag(child) === 'br' || tag(child) === 'cr') text += '\n'
    else if (tag(child) === 'noBreakHyphen') text += '-'
    // Removed text of tracked changes and the fallback copy of a drawing are not shown in Word.
    else if (!['del', 'pPr', 'rPr', 'Fallback', 'delText'].includes(tag(child))) text += paragraphText(child)
  }
  return text
}

function wordBlocks(doc: Document): Block[] {
  const blocks: Block[] = []
  const cellText = (cell: Element): string => [...cell.children].flatMap((c) => (tag(c) === 'p' ? [paragraphText(c)] : tag(c) === 'tbl' ? all(c, 'p').map(paragraphText) : [])).join('\n')
  const walk = (parent: Element) => {
    for (const node of parent.children) {
      if (tag(node) === 'p') for (const line of paragraphText(node).split('\n')) { if (line.trim()) blocks.push({ kind: 'text', text: line.trimEnd() }) }
      if (tag(node) === 'sdt' || tag(node) === 'sdtContent') walk(node)
      if (tag(node) !== 'tbl') continue
      blocks.push(...tableBlock(children(node, 'tr').map((row) => children(row, 'tc').flatMap((cell) => {
        const properties = children(cell, 'tcPr')[0]
        const span = Number(attribute(properties && children(properties, 'gridSpan')[0], 'val')) || 1
        return [cellText(cell), ...Array<string>(Math.min(30, span - 1)).fill('')]
      }))))
    }
  }
  const body = all(doc, 'body')[0]
  if (body) walk(body)
  return blocks
}

/* ---------- Excel ---------- */

function excelBlocks(book: Document, xml: (name: string) => Document | null): Block[] {
  const texts = all(xml('xl/sharedStrings.xml'), 'si').map((si) =>
    all(si, 't').filter((t) => !(t.parentElement && tag(t.parentElement) === 'rPh')).map((t) => t.textContent ?? '').join(''))
  const styles = xml('xl/styles.xml')
  const formats = new Map(all(styles, 'numFmt').map((f) => [f.getAttribute('numFmtId'), f.getAttribute('formatCode') ?? '']))
  const cellFormats = all(styles, 'cellXfs')[0]
  const dates = [...(cellFormats?.children ?? [])].map((x) => {
    const id = Number(x.getAttribute('numFmtId'))
    return (id >= 14 && id <= 17) || id === 22 || /[dmy]/i.test((formats.get(String(id)) ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''))
  })
  const targets = new Map(all(xml('xl/_rels/workbook.xml.rels'), 'Relationship')
    .map((r) => [r.getAttribute('Id'), (r.getAttribute('Target') ?? '').replace(/^\/?(xl\/)?/, 'xl/')]))
  const sheets = all(book, 'sheet').filter((s) => !s.getAttribute('state')?.includes('idden'))
  return sheets.flatMap((sheet): Block[] => {
    const doc = xml(targets.get(attribute(sheet, 'id') ?? '') ?? '')
    if (!doc) return []
    const rows = all(doc, 'row').map((row) => {
      const cells: string[] = []
      for (const cell of children(row, 'c')) {
        const letters = /^[A-Z]+/.exec(cell.getAttribute('r') ?? '')?.[0]
        const column = letters ? [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1 : cells.length
        if (column > 60) continue
        while (cells.length < column) cells.push('')
        const value = children(cell, 'v')[0]?.textContent ?? ''
        const type = cell.getAttribute('t')
        cells[column] = type === 's' ? texts[Number(value)] ?? '' : type === 'inlineStr' ? paragraphText(children(cell, 'is')[0] ?? cell)
          : type === 'e' || type === 'b' ? '' : value && !type && dates[Number(cell.getAttribute('s'))] ? rangeFromDate(Number(value)) : numberText(value)
      }
      return cells
    })
    const table = tableBlock(rows)
    return table.length && sheets.length > 1 ? [{ kind: 'text', text: sheet.getAttribute('name') ?? '' }, ...table] : table
  })
}

/** "0.30000000000000004" as it is shown. */
const numberText = (value: string) => (/^-?\d+\.\d{6,}$/.test(value) ? String(Math.round(Number(value) * 1e4) / 1e4) : value)

/** Excel turns a typed "8-10" into a date, 8 October. In a plan it was a range, the smaller number first. */
function rangeFromDate(serial: number): string {
  const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86_400_000)
  if (Number.isNaN(date.getTime())) return String(serial)
  const [a, b] = [date.getUTCDate(), date.getUTCMonth() + 1]
  return `${Math.min(a, b)}-${Math.max(a, b)}`
}
