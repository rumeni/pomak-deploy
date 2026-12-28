/**
 * Where every client stands, for the coach's overview and client list: the board as the server
 * sent it, filters, sorting and the words for each fact. Work to do, never a judgement.
 */

import { judge, type AccessRegistry, type DashboardAccess } from './access'
import type { ClientRow } from './api'
import { planDate } from './plans'
import { daysSince, type TaskKind } from './tasks'
import { matchesSearch } from './workspace'

export type Signal = 'paused' | 'attention' | 'review' | 'no_program' | 'program_ending' | 'package_ending' | 'no_data' | 'ok'

export interface Adherence {
  /** calendar: a plan with dates; sequence: workouts in order, without dates; none: no plan. */
  mode: 'none' | 'sequence' | 'calendar'
  planned: number | null
  done: number
  due: number
  missed: number
  extra: number
  /** Only for a calendar week that is over and wholly known. */
  percent: number | null
  workouts: number
  goal: number | null
  over: boolean
}

export interface ProgramState {
  state: 'none' | 'upcoming' | 'active' | 'ending' | 'finished'
  name?: string
  weeks?: number | null
  week?: number | null
  program_weeks?: number
  valid_from?: string
  sequential?: boolean
  ends_on?: string | null
  left?: number | null
  done?: number
  total?: number | null
  upcoming: { name: string; valid_from: string } | null
}

export interface PackageState { name: string; remaining: number; total: number; expires_on: string | null; low: boolean; expiring: boolean }
export interface ServiceState { name: string; ends_on: string | null; ending: boolean }

export interface BoardClient {
  client_id: string
  connection_id: string
  access_version: number
  connected_at: string
  status: Signal
  signals: Signal[]
  open: Partial<Record<TaskKind, number>>
  favorite: boolean
  tags: string[]
  last_workout_at: string | null
  week: Adherence
  last_week: Adherence
  program: ProgramState
  package: PackageState | null
  service: ServiceState | null
  checkin: { weekday: number; next_due: string; missing_week: string | null; this_week_received: boolean } | null
  last_checkin: string | null
  next_booking: { id: string; starts_at: string; status: string; name: string } | null
  onboarding: Record<OnboardingStep, boolean>
}

export const ONBOARDING_STEPS = ['intake', 'program', 'goal', 'first_workout'] as const
export type OnboardingStep = typeof ONBOARDING_STEPS[number]

export type PeriodName = 'today' | 'week' | 'last_week'
export const PERIODS: PeriodName[] = ['today', 'week', 'last_week']

export interface PeriodFacts {
  from: string
  to: string
  workouts: number
  trained: number
  sessions: number
  no_shows: number
  new_clients: number
  checkins: number | null
}

export interface Board {
  server_time: string
  periods: Record<PeriodName, PeriodFacts>
  clients: BoardClient[]
}

/** A client in the list: who (the dashboard) and where he stands (the board, once loaded). */
export interface DeskRow { row: ClientRow; board: BoardClient | null }

/**
 * The board under current access. A client of a revoked collaboration is not on it; one whose
 * consents changed since the board was read keeps only what sharing workouts covers, until it is
 * read again (then `stale` lists him).
 */
export function visibleBoard(board: Board | undefined, dashboard: DashboardAccess | undefined, registry: AccessRegistry): { clients: BoardClient[]; stale: string[] } {
  const stale: string[] = []
  const clients = (board?.clients ?? []).flatMap((c) => {
    const { verdict } = judge({ id: c.connection_id, client_id: c.client_id, access_version: c.access_version, connected_at: c.connected_at }, dashboard, registry)
    if (verdict === 'revoked') return []
    if (verdict !== 'stale') return [c]
    stale.push(c.connection_id)
    const open = { ...c.open }
    delete open.low_readiness
    delete open.weekly_checkin
    delete open.checkin_missing
    const signals = c.signals.filter((s) => (s === 'attention' ? !!open.inactive : s === 'review' ? !!open.workout_review : true))
    const shown: Signal[] = signals.length ? signals : ['ok']
    return [{ ...c, open, signals: shown, status: shown[0], checkin: null, last_checkin: null, onboarding: { ...c.onboarding, intake: false } }]
  })
  return { clients, stale }
}

/** The dashboard's clients with their place on the board (matched by collaboration). */
export function deskRows(clients: ClientRow[], board: BoardClient[]): DeskRow[] {
  const byId = new Map(board.map((b) => [b.connection_id, b]))
  return clients.map((row) => ({ row, board: byId.get(row.id) ?? null }))
}

// ---- filters ----

export const DESK_FILTERS = ['attention', 'review', 'checkins', 'unread', 'no_program', 'program_ending', 'package_ending', 'no_data', 'favorite'] as const
export type DeskFilter = typeof DESK_FILTERS[number]

export function isDeskFilter(value: string | null): value is DeskFilter {
  return !!value && (DESK_FILTERS as readonly string[]).includes(value)
}

export function matchesDesk({ row, board }: DeskRow, filter: DeskFilter): boolean {
  if (filter === 'unread') return !!row.unread_messages
  if (!board) return false
  if (filter === 'review') return !!board.open.workout_review
  if (filter === 'checkins') return !!board.open.weekly_checkin
  if (filter === 'favorite') return board.favorite
  return board.signals.includes(filter)
}

/** How many active clients each filter would show (only those not paused). */
export function deskCounts(rows: DeskRow[]): Record<DeskFilter, number> {
  const active = rows.filter(({ row }) => row.status !== 'paused')
  return Object.fromEntries(DESK_FILTERS.map((f) => [f, active.filter((r) => matchesDesk(r, f)).length])) as Record<DeskFilter, number>
}

/** Tags in use, by name; the same tag written differently ("Online", "online") counts once. */
export function allTags(rows: DeskRow[]): string[] {
  const seen = new Map<string, string>()
  for (const { board } of rows) for (const tag of board?.tags ?? []) if (!seen.has(tag.toLowerCase())) seen.set(tag.toLowerCase(), tag)
  return [...seen.values()].sort((a, b) => a.localeCompare(b))
}

// ---- sorting ----

export const DESK_SORTS = ['priority', 'name', 'last_workout', 'regularity', 'ending', 'newest'] as const
export type DeskSort = typeof DESK_SORTS[number]

const SIGNAL_ORDER: Signal[] = ['attention', 'review', 'no_program', 'program_ending', 'package_ending', 'no_data', 'ok', 'paused']
const time = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() : null)

/** The first date something the client has runs out; null when nothing does. */
export function firstEnd(board: BoardClient | null): string | null {
  const program = board?.program.state === 'active' || board?.program.state === 'ending' ? board.program.ends_on ?? null : null
  return [program, board?.package?.expires_on ?? null, board?.service?.ends_on ?? null].filter((x): x is string => !!x).sort()[0] ?? null
}

/** Share of last week's plan (or weekly goal) that was done; null when there is nothing to compare. */
export function regularity(board: BoardClient | null): number | null {
  const week = board?.last_week
  if (!week) return null
  if (week.percent !== null) return week.percent / 100
  return week.goal ? Math.min(1, week.workouts / week.goal) : null
}

export function sortDesk(rows: DeskRow[], sort: DeskSort): DeskRow[] {
  const byName = (a: DeskRow, b: DeskRow) => a.row.client.name.localeCompare(b.row.client.name)
  // Unknown values always go last, whatever the direction.
  const by = (value: (r: DeskRow) => number | null) => (a: DeskRow, b: DeskRow) => {
    const [x, y] = [value(a), value(b)]
    if (x === y) return byName(a, b)
    if (x === null) return 1
    return y === null ? -1 : x - y
  }
  const compare = {
    name: byName,
    priority: by((r) => (r.board ? SIGNAL_ORDER.indexOf(r.board.status) - (r.board.favorite ? 0.5 : 0) : null)),
    last_workout: by((r) => time(r.row.last_workout_at)),
    regularity: by((r) => regularity(r.board)),
    ending: by((r) => time(firstEnd(r.board))),
    newest: by((r) => -(time(r.row.connected_at) ?? 0)),
  }[sort]
  return [...rows].sort(compare)
}

export function filterDesk(rows: DeskRow[], { query = '', filter = null, tag = null }: { query?: string; filter?: DeskFilter | null; tag?: string | null }): DeskRow[] {
  return rows.filter((r) =>
    (matchesSearch(r.row.client.name, query) || (!!query.trim() && !!r.board?.tags.some((x) => matchesSearch(x, query))))
    && (!filter || matchesDesk(r, filter))
    && (!tag || !!r.board?.tags.some((x) => x.toLowerCase() === tag.toLowerCase())))
}

// ---- words ----

type T = (key: string, options?: Record<string, unknown>) => string

/** Why the client has his status: every fact behind it, most pressing first. */
export function reasonsOf(board: BoardClient, t: T, now: Date): string[] {
  const { open, program, package: pack, service } = board
  const found: (string | false | null | undefined)[] = [
    !!open.inactive && (board.last_workout_at
      ? t('desk.reason.inactive', { count: daysSince(board.last_workout_at, now) }) : t('desk.reason.neverTrained')),
    !!open.low_readiness && t('desk.reason.lowReadiness'),
    !!open.checkin_missing && t('desk.reason.checkinMissing'),
    !!open.workout_review && t('desk.reason.workoutReview', { count: open.workout_review }),
    !!open.weekly_checkin && t('desk.reason.weeklyCheckin', { count: open.weekly_checkin }),
  ]
  if (board.signals.includes('no_program')) found.push(program.state === 'finished' ? t('desk.reason.programFinished', { name: program.name }) : t('desk.reason.noProgram'))
  if (board.signals.includes('program_ending')) found.push(endingText(program, t))
  if (board.signals.includes('package_ending')) {
    if (pack?.low) found.push(t('desk.reason.packageLow', { count: pack.remaining }))
    if (pack?.expiring && pack.expires_on) found.push(t('desk.reason.packageExpiring', { date: planDate(pack.expires_on) }))
    if (service?.ending && service.ends_on) found.push(t('desk.reason.serviceEnding', { name: service.name, date: planDate(service.ends_on) }))
  }
  if (board.signals.includes('no_data')) found.push(t('desk.reason.noData'))
  if (board.status === 'paused') found.push(t('desk.reason.paused'))
  return found.filter((x): x is string => !!x)
}

function endingText(program: ProgramState, t: T): string {
  return program.ends_on ? t('desk.reason.programEnds', { date: planDate(program.ends_on) }) : t('desk.reason.programLeft', { count: program.left ?? 0 })
}

/**
 * How the week goes against the plan. A plan with dates shows done of planned and what was
 * missed; a program done in order has no missed days, so it only shows what was done.
 */
export function adherenceText(week: Adherence, t: T): { main: string; details: string[] } {
  if (week.mode === 'calendar') {
    return {
      main: week.planned ? t('desk.week.doneOf', { done: week.done, count: week.planned }) : t('desk.week.nothingPlanned'),
      details: [
        week.due > 0 && t('desk.week.due', { count: week.due }),
        week.missed > 0 && t('desk.week.missed', { count: week.missed }),
        week.extra > 0 && t('desk.week.extra', { count: week.extra }),
        week.percent !== null && t('desk.week.percent', { value: week.percent }),
      ].filter((x): x is string => !!x),
    }
  }
  return {
    main: week.mode === 'sequence' ? t('desk.week.fromProgram', { count: week.done }) : t('desk.week.workouts', { count: week.workouts }),
    details: [
      week.mode === 'sequence' && week.extra > 0 && t('desk.week.extra', { count: week.extra }),
      week.goal !== null && t('desk.week.goal', { count: week.goal }),
    ].filter((x): x is string => !!x),
  }
}

/** The program in one line: "Snaga, nedelja 3 od 8" or "Snaga, 12 od 24 treninga". */
export function programText(program: ProgramState, t: T): string {
  if (program.state === 'none') return t('desk.program.none')
  if (program.state === 'upcoming') return t('desk.program.upcoming', { name: program.upcoming?.name ?? '', date: planDate(program.upcoming?.valid_from ?? '') })
  if (program.state === 'finished') return t('desk.program.finished', { name: program.name })
  if (program.sequential) {
    return program.total ? t('desk.program.sequence', { name: program.name, done: program.done, total: program.total })
      : t('desk.program.sequenceOpen', { name: program.name, count: program.done ?? 0 })
  }
  return program.weeks ? t('desk.program.week', { name: program.name, week: program.week, weeks: program.weeks })
    : t('desk.program.weekOpen', { name: program.name, week: program.week })
}
