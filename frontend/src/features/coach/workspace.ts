/**
 * Coach workspace helpers without React: which space a route belongs to, the invite link and
 * its QR code, a pending invite across login, client search and readiness reasons.
 */

/** The coach space lives under /trener; everything else is the personal space. */
export function isCoachSpacePath(pathname: string): boolean {
  return pathname === '/trener' || pathname.startsWith('/trener/')
}

/** The personal space's own screens: where a coach is asked the personal starting questions. */
export function isPersonalSpacePath(pathname: string): boolean {
  return ['/danas', '/trening', '/ishrana', '/napredak'].some((base) => pathname === base || pathname.startsWith(`${base}/`))
}

/**
 * "Invite a client" from another coach screen. With `returnTo`, closing the invitation goes back
 * there (e.g. assigning a program, with the program still chosen).
 */
export function inviteClientPath(returnTo?: string): string {
  return returnTo ? `/trener/klijenti?dodaj=1&nazad=${encodeURIComponent(returnTo)}` : '/trener/klijenti?dodaj=1'
}

/** Only a path inside the coach space is followed back, never another site. */
export function coachReturnPath(value: string | null): string | null {
  return value && isCoachSpacePath(value.split(/[?#]/)[0]) && !value.startsWith('//') ? value : null
}

const LAST_SPACE = 'pomak.coachSpace.'

/** Remembers which space a coach used last, so the app reopens there (per account). */
export function rememberSpace(ownerId: string, space: 'coach' | 'personal'): void {
  try { localStorage.setItem(LAST_SPACE + ownerId, space) } catch { /* private mode: not remembered */ }
}

/** Where the app opens for a signed-in user: the coach space they last used, or Today. */
export function appHome(me: { id: string; profile?: { is_coach?: boolean } }): string {
  return me.profile?.is_coach && lastSpace(me.id) === 'coach' ? '/trener' : '/danas'
}

export function lastSpace(ownerId: string): 'coach' | 'personal' {
  try {
    return localStorage.getItem(LAST_SPACE + ownerId) === 'personal' ? 'personal' : 'coach'
  } catch {
    return 'coach'
  }
}

/** Crockford base32 (no I, L, O, U), as the server makes them: 8 symbols, shown as ABCD-EFGH. */
const SHORT_CODE = /^[0-9A-HJKMNP-TV-Z]{8}$/
/** Codes of the first app versions (16 hex characters) still work. */
const LEGACY_CODE = /^[0-9A-F]{16}$/

/**
 * The invite code in whatever the client has: a typed code (any case, with or without the dash
 * or spaces), a scanned QR code or a pasted link. I/L read as 1 and O as 0, like on the server.
 */
export function normalizeInviteCode(raw: string): string | null {
  if (typeof raw !== 'string' || raw.length > 300) return null
  let text = raw.trim()
  const link = /\/povezi\/([^/?#\s]+)/.exec(text)
  if (link) {
    try { text = decodeURIComponent(link[1]) } catch { return null }
  }
  const value = text.replace(/[\s-]/g, '').toUpperCase()
  if (LEGACY_CODE.test(value)) return value
  const read = value.replace(/O/g, '0').replace(/[IL]/g, '1')
  return SHORT_CODE.test(read) ? read : null
}

/** ABCD-EFGH: easier to read aloud and type. Old 16-character codes stay as they are. */
export function formatInviteCode(code: string): string {
  return code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code
}

/** The link a coach sends (and the QR code holds). It opens the app, or the web app. */
export function inviteLink(origin: string, code: string): string {
  return `${origin.replace(/\/$/, '')}/povezi/${code}`
}

/** The code of an app link (https://…/povezi/CODE or pomak://povezi/CODE), or null. */
export function inviteCodeFromUrl(url: string): string | null {
  return /\/\/[^/]*\/povezi\/|^pomak:\/\/povezi\//.test(url) ? normalizeInviteCode(url.replace(/^pomak:\/\/povezi\//, '/povezi/')) : null
}

const PENDING_INVITE = 'pomak.pendingInvite'
/** As long as an invitation lives. */
const PENDING_TTL_MS = 24 * 60 * 60 * 1000

/**
 * A code from an invite link opened before logging in. Kept in localStorage (not the tab), so it
 * survives signing up, confirming the email in another tab and onboarding; used once.
 */
export function savePendingInvite(code: string, now = Date.now()): void {
  try { localStorage.setItem(PENDING_INVITE, JSON.stringify({ code, at: now })) } catch { /* the code can still be typed */ }
}

export function peekPendingInvite(now = Date.now()): string | null {
  try {
    const raw = localStorage.getItem(PENDING_INVITE)
    if (!raw) return null
    const saved = JSON.parse(raw) as { code?: unknown; at?: unknown }
    if (typeof saved.code !== 'string' || typeof saved.at !== 'number' || now - saved.at > PENDING_TTL_MS || now < saved.at - 60_000) {
      localStorage.removeItem(PENDING_INVITE)
      return null
    }
    return normalizeInviteCode(saved.code)
  } catch {
    return null
  }
}

export function takePendingInvite(now = Date.now()): string | null {
  const code = peekPendingInvite(now)
  try { localStorage.removeItem(PENDING_INVITE) } catch { /* nothing kept */ }
  return code
}

/** Case- and diacritics-insensitive (č/ć/š/ž/đ), so "djordje" finds "Đorđe". */
export function foldSearch(text: string): string {
  return text
    .toLowerCase()
    .replace(/đ/g, 'dj')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
}

export function matchesSearch(name: string, query: string): boolean {
  const q = foldSearch(query)
  return !q || foldSearch(name).includes(q)
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '?'
  const letters = parts.length === 1 ? parts[0].slice(0, 2) : parts[0][0] + parts[parts.length - 1][0]
  return letters.toUpperCase()
}

export type ReadinessAnswers = Partial<Record<'sleep_hours' | 'motivation' | 'stress' | 'soreness_upper' | 'soreness_lower' | 'hydration', number>>

/**
 * The answers that pulled a readiness score down, worst first. Facts the client gave
 * ("5 h of sleep"), not conclusions; the score itself never changes any load.
 */
export function readinessReasons(answers: ReadinessAnswers): { field: keyof ReadinessAnswers; value: number }[] {
  const weight: { field: keyof ReadinessAnswers; bad: (v: number) => number }[] = [
    { field: 'sleep_hours', bad: (v) => (v <= 6 ? 7 - v : 0) },
    { field: 'stress', bad: (v) => (v >= 4 ? v - 3 : 0) },
    { field: 'soreness_upper', bad: (v) => (v >= 4 ? v - 3 : 0) },
    { field: 'soreness_lower', bad: (v) => (v >= 4 ? v - 3 : 0) },
    { field: 'motivation', bad: (v) => (v <= 2 ? 3 - v : 0) },
    { field: 'hydration', bad: (v) => (v <= 2 ? 3 - v : 0) },
  ]
  return weight
    .map(({ field, bad }) => ({ field, value: answers[field], badness: answers[field] == null ? 0 : bad(answers[field]!) }))
    .filter((r) => r.badness > 0)
    .sort((a, b) => b.badness - a.badness)
    .map(({ field, value }) => ({ field, value: value! }))
}

/** QR modules (true = dark) for a text, with the quiet zone left to the drawing. */
export async function qrModules(text: string): Promise<boolean[][]> {
  const zxing = await import('@zxing/library')
  const matrix = zxing.QRCodeEncoder.encode(text, zxing.QRCodeDecoderErrorCorrectionLevel.M).getMatrix()
  const size = matrix.getWidth()
  return Array.from({ length: size }, (_, y) => Array.from({ length: size }, (_, x) => matrix.get(x, y) === 1))
}

/** One SVG path for all dark modules (one unit per module), small enough for a data attribute. */
export function qrPath(modules: boolean[][], margin = 2): string {
  const parts: string[] = []
  modules.forEach((row, y) => row.forEach((dark, x) => {
    if (dark) parts.push(`M${x + margin} ${y + margin}h1v1h-1z`)
  }))
  return parts.join('')
}
