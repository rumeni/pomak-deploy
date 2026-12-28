import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../../lib/api', () => ({ api: {}, errorMessage: String }))

import { accessRegistry, dashboardAccess, visibleTaskList } from './access'
import type { ClientRow } from './api'
import {
  adherenceText, allTags, deskCounts, deskRows, filterDesk, isDeskFilter, programText, reasonsOf, sortDesk, visibleBoard,
  type Adherence, type Board, type BoardClient, type ProgramState,
} from './board'
import { logState } from './logState'
import { taskLink } from './taskLink'
import { byPriority, type CoachTask, type TaskKind } from './tasks'
import { taskText } from './taskText'

const NOW = new Date('2026-12-16T12:00:00Z')
const CONNECTED = '2026-11-01T10:00:00Z'
const t = (key: string, o?: Record<string, unknown>) => (o ? `${key}(${Object.values(o).join(',')})` : key)

const week = (patch: Partial<Adherence> = {}): Adherence => ({
  mode: 'none', planned: null, done: 0, due: 0, missed: 0, extra: 0, percent: null, workouts: 0, goal: null, over: false, ...patch,
})
const program = (patch: Partial<ProgramState> = {}): ProgramState => ({ state: 'none', upcoming: null, ...patch })
const client = (id: string, patch: Partial<BoardClient> = {}): BoardClient => ({
  client_id: id, connection_id: `conn-${id}`, access_version: 1, connected_at: CONNECTED, status: 'ok', signals: ['ok'], open: {},
  favorite: false, tags: [], last_workout_at: null, week: week(), last_week: week(), program: program(), package: null, service: null,
  checkin: null, last_checkin: null, next_booking: null, onboarding: { intake: true, program: true, goal: true, first_workout: true }, ...patch,
})
const row = (id: string, name: string, patch: Record<string, unknown> = {}) => ({
  id: `conn-${id}`, client: { id, name }, status: 'active', access_version: 1, connected_at: CONNECTED, last_workout_at: null,
  share_measurements: true, share_nutrition: true, share_readiness: true, unread_messages: 0, ...patch,
}) as unknown as ClientRow
const names = (rows: { row: ClientRow }[]) => rows.map((r) => r.row.client.name)
const dashboard = (rows: unknown[], archived: string[] = []) =>
  ({ role: 'coach', clients: rows, archived_clients: archived.map((id) => ({ id })), server_time: '2026-12-16T11:00:00Z' }) as never

describe('the client list of the desk', () => {
  const rows = deskRows(
    [
      row('a', 'Ana', { unread_messages: 2, last_workout_at: '2026-12-15T10:00:00Z' }),
      row('b', 'Đorđe', { last_workout_at: '2026-12-01T10:00:00Z' }),
      row('c', 'Ceca'),
      row('p', 'Pavle', { status: 'paused' }),
    ],
    [
      client('a', { status: 'review', signals: ['review'], open: { workout_review: 1 }, tags: ['Online'], last_week: week({ percent: 80 }) }),
      client('b', { status: 'attention', signals: ['attention', 'no_program'], open: { inactive: 1 }, tags: ['online', 'Takmičar'], last_week: week({ workouts: 1, goal: 4 }) }),
      client('p', { status: 'paused', signals: ['paused', 'no_program'], favorite: true }),
    ],
  )

  it('narrows by status, unread messages and tag, however the tag is written', () => {
    expect(names(filterDesk(rows, { filter: 'no_program' }))).toEqual(['Đorđe', 'Pavle'])
    expect(names(filterDesk(rows, { filter: 'unread' }))).toEqual(['Ana'])
    expect(names(filterDesk(rows, { filter: 'review' }))).toEqual(['Ana'])
    expect(names(filterDesk(rows, { tag: 'ONLINE' }))).toEqual(['Ana', 'Đorđe'])
    expect(allTags(rows)).toEqual(['Online', 'Takmičar'])
  })

  it('finds a client by name without diacritics, or by tag', () => {
    expect(names(filterDesk(rows, { query: 'djordje' })).concat(names(filterDesk(rows, { query: 'đor' })))).toContain('Đorđe')
    expect(names(filterDesk(rows, { query: 'takmi' }))).toEqual(['Đorđe'])
  })

  it('counts leave out paused clients', () => {
    const counts = deskCounts(rows)
    expect(counts.no_program).toBe(1)
    expect(counts.favorite).toBe(0)
    expect(counts.attention).toBe(1)
  })

  it('sorts by what presses most, and always puts the unknown last', () => {
    expect(names(sortDesk(rows, 'priority'))).toEqual(['Đorđe', 'Ana', 'Pavle', 'Ceca'])
    expect(names(sortDesk(rows, 'last_workout')).slice(0, 2)).toEqual(['Đorđe', 'Ana'])
    expect(names(sortDesk(rows, 'regularity')).slice(0, 2)).toEqual(['Đorđe', 'Ana'])
  })

  it('takes only known filters from the address', () => {
    expect(isDeskFilter('review')).toBe(true)
    expect(isDeskFilter('drugo')).toBe(false)
    expect(isDeskFilter(null)).toBe(false)
  })
})

describe('the board follows the access known now', () => {
  const board = (clients: BoardClient[]): Board => ({ server_time: '2026-12-16T11:00:00Z', periods: {} as Board['periods'], clients })
  const consented = client('a', {
    status: 'attention', signals: ['attention', 'review'], open: { low_readiness: 1, workout_review: 2, checkin_missing: 1 },
    last_checkin: '2026-12-07', checkin: { weekday: 6, next_due: '2026-12-20', missing_week: '2026-12-07', this_week_received: false },
  })

  it('a board read before a consent was taken back loses what the consent covered', () => {
    const registry = accessRegistry(new QueryClient())
    const view = visibleBoard(board([consented]), dashboardAccess(dashboard([row('a', 'Ana', { access_version: 2, share_readiness: false })]), registry), registry)
    expect(view.stale).toEqual(['conn-a'])
    expect(view.clients[0]).toMatchObject({ status: 'review', signals: ['review'], open: { workout_review: 2 }, checkin: null, last_checkin: null })
    expect(view.clients[0].open).not.toHaveProperty('low_readiness')
    expect(view.clients[0].onboarding.intake).toBe(false)
  })

  it('a client whose collaboration ended is not on it, however late the answer comes', () => {
    const registry = accessRegistry(new QueryClient())
    const ended = dashboardAccess(dashboard([], ['conn-a']), registry)
    expect(visibleBoard(board([consented]), ended, registry).clients).toEqual([])
    expect(visibleBoard(board([consented]), undefined, registry).clients).toEqual([])
  })

  it('a missing check-in read before the consent changed is not a task', () => {
    const registry = accessRegistry(new QueryClient())
    const access = dashboardAccess(dashboard([row('a', 'Ana', { access_version: 2 })]), registry)
    const task = { ...taskOf('checkin_missing'), connection: { id: 'conn-a', access_version: 1, connected_at: CONNECTED }, client: { id: 'a', name: 'Ana' } }
    expect(visibleTaskList([task], access, registry)).toEqual([])
    expect(visibleTaskList([{ ...task, connection: { ...task.connection, access_version: 2 } }], access, registry)).toHaveLength(1)
  })
})

describe('words of the desk', () => {
  it('a program done in order never has missed workouts or a percentage', () => {
    const text = adherenceText(week({ mode: 'sequence', done: 2, extra: 1, missed: 3, percent: 40, goal: 3 }), t)
    expect(text).toEqual({ main: 'desk.week.fromProgram(2)', details: ['desk.week.extra(1)', 'desk.week.goal(3)'] })
  })

  it('a plan with dates says what is done, still to come and missed', () => {
    expect(adherenceText(week({ mode: 'calendar', planned: 4, done: 2, due: 1, missed: 1 }), t))
      .toEqual({ main: 'desk.week.doneOf(2,4)', details: ['desk.week.due(1)', 'desk.week.missed(1)'] })
    expect(adherenceText(week({ mode: 'calendar', planned: 4, done: 3, missed: 1, percent: 75, over: true }), t).details).toContain('desk.week.percent(75)')
    expect(adherenceText(week({ mode: 'calendar', planned: 0 }), t).main).toBe('desk.week.nothingPlanned')
  })

  it('every status has its reason', () => {
    const reasons = reasonsOf(client('a', {
      status: 'attention', signals: ['attention', 'program_ending', 'package_ending'], open: { inactive: 1 }, last_workout_at: '2026-12-07T12:00:00Z',
      program: program({ state: 'ending', name: 'Snaga', left: 2 }),
      package: { name: 'Deset', remaining: 1, total: 10, expires_on: null, low: true, expiring: false },
    }), t, NOW)
    expect(reasons).toEqual(['desk.reason.inactive(9)', 'desk.reason.programLeft(2)', 'desk.reason.packageLow(1)'])
    expect(reasonsOf(client('a', { status: 'attention', signals: ['attention'], open: { inactive: 1 } }), t, NOW)).toEqual(['desk.reason.neverTrained'])
  })

  it('says where the program is', () => {
    expect(programText(program(), t)).toBe('desk.program.none')
    expect(programText(program({ state: 'active', name: 'Snaga', week: 3, weeks: 8 }), t)).toBe('desk.program.week(Snaga,3,8)')
    expect(programText(program({ state: 'active', name: 'Snaga', sequential: true, done: 12, total: 24 }), t)).toBe('desk.program.sequence(Snaga,12,24)')
  })
})

const taskOf = (kind: TaskKind, data: CoachTask['data'] = {}): CoachTask => ({
  id: kind, kind, state: 'open', snoozed_until: null, resolved_at: null, event_at: '2026-12-15T10:00:00Z', data, client: { id: 'a', name: 'Ana' },
})

describe('tasks the app opens by itself', () => {
  it('puts people first, then reviews, then plans and packages', () => {
    const kinds: TaskKind[] = ['personal_record', 'package_low', 'workout_review', 'inactive', 'no_program', 'low_readiness']
    expect(byPriority(kinds.map((k) => taskOf(k))).map((x) => x.kind))
      .toEqual(['inactive', 'low_readiness', 'workout_review', 'package_low', 'no_program', 'personal_record'])
  })

  it('leads straight to what each one is about', () => {
    expect(taskLink(taskOf('checkin_missing', { week_start: '2026-12-07' }))).toEqual({ to: '/trener/klijenti/a/nedelja?od=2026-12-07', kind: 'week' })
    expect(taskLink(taskOf('no_program')).to).toBe('/trener/programi/dodela?klijent=a')
    expect(taskLink(taskOf('program_ending')).to).toBe('/trener/klijenti/a?tab=plan')
    expect(taskLink(taskOf('package_low')).to).toBe('/trener/klijenti/a?tab=collaboration')
    expect(taskLink(taskOf('workout_review', { workout_id: 'w1' })).to).toBe('/trener/klijenti/a/trening/w1')
  })

  it('has words for every kind, also for one only a newer server knows', () => {
    expect(taskText(taskOf('package_low', { package: 'Deset', remaining: 1 }), t, false, NOW)).toEqual({ title: 'desk.task.packageLow(Deset)', detail: 'desk.task.sessionsLeft(1)' })
    expect(taskText(taskOf('program_ending', { program: 'Snaga', left: 2 }), t, false, NOW).detail).toBe('desk.reason.programLeft(2)')
    expect(taskText(taskOf('something_new' as TaskKind), t, false, NOW).title).toBe('desk.task.other')
    expect(taskLink(taskOf('something_new' as TaskKind)).kind).toBe('client')
  })
})

it('a day without food entries is not a day off the plan', () => {
  expect(logState({ date: '2026-12-15', status: null, entries: 0 }, '2026-12-16')).toBe('none')
  expect(logState({ date: '2026-12-15', status: 'in_progress', entries: 2 }, '2026-12-16')).toBe('partial')
  expect(logState({ date: '2026-12-15', status: 'complete', entries: 5 }, '2026-12-16')).toBe('complete')
  expect(logState({ date: '2026-12-17', status: null, entries: 0 }, '2026-12-16')).toBe('future')
})
