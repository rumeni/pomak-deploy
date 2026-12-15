import { plain } from './words'

/** Letters and digits a recogniser takes for one another, only where a number makes it certain. */
export function repairText(line: string): string {
  return line
    // Specks at the ends; 30" are seconds.
    .replace(/(?<=\d)\s?[“”„]$/, '"').replace(/(?:[|¦_~“”„—–-]|(?<!\d)")+$/g, '').replace(/^[|¦_~“”„"]+\s*/g, '')
    // "Q8", "©8" at the end of a set is "@8".
    .replace(/(\d\s?[xX×]\s?\S.*\s)[Q©®€](?=\d)/g, '$1@')
    // A dollar in a plan is an eight with a shadow on it.
    .replace(/\$(?=\d)/g, '8')
    .replace(/(\d)\s?m[!|1I](?![\w])/g, '$1ml')
    .replace(/(?<![\p{L}\d])[lI|!](?=\d+\s*(?:g|ml|kg|x)\b)/gu, '1')
    .replace(/(?<=\d)[oO](?=[\doO]*\s*(?:g|ml|kg|x)\b)/g, '0')
    .replace(/(?<=\d\s?)[×хХ](?=\s?\d)/g, 'x')
    .trim()
}

const WORDS = ['ponedeljak', 'utorak', 'sreda', 'cetvrtak', 'petak', 'subota', 'nedelja', 'ukupno', 'dorucak', 'rucak', 'vecera', 'uzina']
const SHOWN = ['PONEDELJAK', 'UTORAK', 'SREDA', 'ČETVRTAK', 'PETAK', 'SUBOTA', 'NEDELJA', 'UKUPNO', 'DORUČAK', 'RUČAK', 'VEČERA', 'UŽINA']

/** How many letters have to change to make one word of the other. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next.push(Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)))
    row = next
  }
  return row[b.length]
}

/** A day or "Ukupno" alone on its line, read with a wrong letter or two: "PEIAK" is "PETAK". */
export function repairHeading(line: string): string {
  const word = plain(line)
  if (!/^[a-z0-9]{4,12}$/.test(word)) return line
  // Read right: "Ručak" is not "Doručak" with two letters missing.
  if (WORDS.includes(word)) return line
  const away = WORDS.map((w) => distance(word, w))
  const at = away.indexOf(Math.min(...away))
  return away[at] <= (WORDS[at].length > 6 ? 2 : 1) ? SHOWN[at] : line
}

/** One line as it was most likely written; '' for a speck that was taken for letters. */
export function repair(line: string): string {
  const text = repairHeading(repairText(line))
  // A piece of a line is read as one letter, again and again: "LL". "Fly" and "GHD" are names.
  return /\d|[aeiour]/.test(plain(text)) || new Set(plain(text).replace(/ /g, '')).size > 1 ? text : ''
}
