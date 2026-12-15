/**
 * Comparing names as people write them: Cyrillic or Latin, with or without č/ć/š/ž/đ, in any case
 * ("bučicama", "bučicom") and with a small typo. No guessing: the same text always gives the same result.
 */

const CYRILLIC: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', ђ: 'đ', е: 'e', ж: 'ž', з: 'z', и: 'i', ј: 'j', к: 'k', л: 'l', љ: 'lj', м: 'm', н: 'n', њ: 'nj',
  о: 'o', п: 'p', р: 'r', с: 's', т: 't', ћ: 'ć', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'č', џ: 'dž', ш: 'š',
}

/** Cyrillic as Latin; the rest of the text stays as it is. */
export const toLatin = (text: string): string => text.replace(/[Ѐ-ӿ]/g, (c) => {
  const lower = c.toLowerCase()
  const latin = CYRILLIC[lower] ?? c
  return c === lower ? latin : latin[0].toUpperCase() + latin.slice(1)
})

/** Lower case, without diacritics and punctuation. */
export const plain = (text: string): string => toLatin(text).toLowerCase().replace(/đ/g, 'dj').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').trim()

const SMALL_WORDS = new Set(['sa', 's', 'na', 'od', 'za', 'u', 'i', 'ili', 'po', 'iz', 'do', 'ka', 'the', 'with', 'of', 'a', 'and', 'on', 'to'])
const ENDINGS = ['ovima', 'evima', 'ama', 'ima', 'ovi', 'evi', 'ova', 'eva', 'om', 'em', 'im', 'ih', 'oj', 'og', 'eg', 'a', 'e', 'i', 'o', 'u']

/** A word without its case ending: "bučicama", "bučicom" and "bučice" are the same word. */
export function stem(word: string): string {
  const ending = ENDINGS.find((e) => word.endsWith(e) && word.length - e.length >= 3)
  return ending ? word.slice(0, -ending.length) : word
}

export const words = (text: string): string[] => plain(text).split(' ').filter((w) => w && !SMALL_WORDS.has(w)).map(stem)

/** One letter added, missing, changed or swapped with the next. */
function oneTypo(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  const rest = (x: string, n: number) => x.slice(i + n)
  return rest(a, 1) === rest(b, 1) || rest(a, 1) === rest(b, 0) || rest(a, 0) === rest(b, 1)
    || (a[i] === b[i + 1] && a[i + 1] === b[i] && rest(a, 2) === rest(b, 2))
}

/** How alike a written stem is to a known one: 1 the same, 0 different. */
function alike(a: string, b: string): number {
  if (a === b) return 1
  if (Math.min(a.length, b.length) >= 4 && oneTypo(a, b)) return 0.8
  // "buč." for "bučicama".
  return a.length >= 3 && b.startsWith(a) ? 0.6 : 0
}

export interface Named { id: string; name: string; aliases: string }
/** Better than any score from words: the whole text is a name people use for it. */
const EXACT = { shorthand: 1.05, name: 1.02, alias: 1 }
export interface Match<T> { item: T; score: number }
export interface Catalog<T extends Named> { find: (text: string, limit?: number) => Match<T>[] }

/**
 * Finds names in a list. A rare word ("rumunsko") counts for more than a common one ("bučicama"); every
 * word of the text should be among the names of the item, and the closest single name decides.
 */
export function catalog<T extends Named>(items: T[], shorthand: (item: T) => string[] = () => []): Catalog<T> {
  const together = (text: string) => words(text).join('')
  const entries = items.map((item) => {
    const names = [item.name, ...item.aliases.split(',')].map(words).filter((n) => n.length)
    return { item, names, all: [...new Set(names.flat())], exact: new Map([
      ...item.aliases.split(',').map((n) => [together(n), EXACT.alias] as const), [together(item.name), EXACT.name] as const, ...shorthand(item).map((n) => [together(n), EXACT.shorthand] as const),
    ]) }
  })
  const seen = new Map<string, number>()
  for (const { all } of entries) for (const w of all) seen.set(w, (seen.get(w) ?? 0) + 1)
  const weight = (w: string) => Math.log(1 + items.length / (seen.get(w) ?? 1))
  const covered = (from: string[], by: string[]) => {
    let sum = 0, total = 0
    for (const w of from) {
      const worth = weight(w)
      total += worth
      sum += worth * Math.max(0, ...by.map((x) => alike(w, x)))
    }
    return total ? sum / total : 0
  }
  return {
    find(text, limit = 6) {
      const asked = [...new Set(words(text))]
      if (!asked.length) return []
      const whole = together(text)
      // Among equally good ones first what begins the same way: "hleb" is "Hleb, beli" before "Pita hleb".
      const begins = (item: T) => Number(words(item.name)[0] === words(text)[0])
      return entries.flatMap(({ item, names, all, exact }) => {
        const known = exact.get(whole)
        if (known) return [{ item, score: known }]
        const inAll = covered(asked, all)
        if (inAll < 0.3) return []
        const closest = Math.max(...names.map((n) => { const [q, c] = [covered(asked, n), covered(n, asked)]; return q + c ? (2 * q * c) / (q + c) : 0 }))
        return [{ item, score: 0.99 * (0.5 * inAll + 0.5 * closest) }]
      }).sort((a, b) => b.score - a.score || begins(b.item) - begins(a.item) || a.item.name.length - b.item.name.length || a.item.name.localeCompare(b.item.name)).slice(0, limit)
    },
  }
}

/** Surely the first one, probably the first one, or nothing like it. */
export type Confidence = 'sure' | 'check' | 'none'
export function confidence(found: Match<unknown>[]): Confidence {
  if (!found.length || found[0].score < 0.45) return 'none'
  const ahead = found[0].score - (found[1]?.score ?? 0)
  return (found[0].score >= EXACT.alias && ahead > 0.001) || (found[0].score >= 0.88 && ahead >= 0.08) ? 'sure' : 'check'
}
