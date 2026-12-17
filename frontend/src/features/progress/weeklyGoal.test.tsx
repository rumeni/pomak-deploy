// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { OutboxRow } from '../../lib/db'
import type { StreakSummary } from './streakModel'

const server = vi.hoisted(() => ({ calls: [] as string[], summary: null as unknown, fail: false }))
const identity = vi.hoisted(() => ({ ownerId: 'u', sessionId: 'login-a' }))
const outbox = vi.hoisted(() => ({ rows: [] as unknown[] }))
const haptics = vi.hoisted(() => ({ impact: vi.fn(async () => {}) }))

vi.mock('../../lib/api', () => ({
  api: {
    get: vi.fn(async (url: string, config?: { params?: Record<string, unknown> }) => {
      server.calls.push(`GET ${url} ${JSON.stringify(config?.params ?? {})}`)
      if (server.fail) throw new Error('offline')
      return { data: server.summary }
    }),
    put: vi.fn(async (url: string, body: unknown) => { server.calls.push(`PUT ${url} ${JSON.stringify(body)}`); return { data: server.summary } }),
    delete: vi.fn(async (url: string) => { server.calls.push(`DELETE ${url}`); return { data: server.summary } }),
  },
  scopeIsCurrent: (scope: { ownerId: string; session: { id: string } }) =>
    scope.ownerId === identity.ownerId && scope.session.id === identity.sessionId,
  errorMessage: () => 'Neuspelo.',
}))
vi.mock('../../lib/currentUser', () => ({ getCurrentUserId: () => identity.ownerId }))
vi.mock('../../lib/tokens', () => ({ tokens: { session: () => ({ id: identity.sessionId }) } }))
vi.mock('../workout/outbox', () => ({ usePendingSessions: () => outbox.rows }))
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }))
vi.mock('@capacitor/haptics', () => ({ Haptics: haptics, ImpactStyle: { Light: 'LIGHT' } }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, o?: Record<string, unknown>) => (o ? `${key}(${Object.values(o).join(',')})` : key), i18n: { language: 'sr' } }),
}))

const { withPending, streakMessage, workoutDay, athleteToday } = await import('./streakModel')
const { StreakLine, WeekTile, WeeklyStreakSection } = await import('./WeeklyGoal')
const { useSetWeeklyGoal, useStopWeeklyGoal } = await import('./streakApi')
const { api } = await import('../../lib/api')

const days = (counts: number[]) => counts.map((count, i) => ({ date: `2027-01-0${4 + i}`, count }))

function summary(extra: Partial<StreakSummary['week']> = {}, streak: Partial<StreakSummary['streak']> = {}): StreakSummary {
  return {
    today: '2027-01-06',
    goal: { id: 'g', target: 3, start_date: '2026-12-01' },
    suggested_target: null,
    week: { week_start: '2027-01-04', week_end: '2027-01-10', count: 1, target: 3, met: false, remaining: 2, days_left: 4,
      days: days([1, 0, 0, 0, 0, 0, 0]), session_ids: ['a'], ...extra },
    streak: { current: 2, longest: 5, includes_this_week: false, ...streak },
    history: [
      { week_start: '2027-01-04', count: 1, target: 3, met: false, current: true },
      { week_start: '2026-12-28', count: 3, target: 3, met: true, current: false },
    ],
    goals: [{ target: 3, start_date: '2026-12-01', closed_on: null, status: 'active' }],
  }
}

function row(id: string, startedAt: string, extra: Partial<OutboxRow> = {}, offset: number | undefined = 60): OutboxRow {
  return { id, ownerId: 'u', exercises: [], queuedAt: startedAt, attempts: 0, error: null,
    payload: { id, routine_id: null, name: 'T', started_at: startedAt, finished_at: startedAt, plan_snapshot: null, feeling: null, notes: '',
      exercises: [{ exercise_id: 'e', notes: '', sets: [{ set_type: 'working', weight_kg: '50', reps: 5, duration_seconds: null, distance_m: null, completed_at: null }] }], ...(offset === undefined ? {} : { utc_offset_minutes: offset }) }, ...extra } as OutboxRow
}

describe('offline workouts in the week', () => {
  it('a workout waiting to be sent counts at once, on its own local day, and only once', () => {
    const merged = withPending(summary(), [row('b', '2027-01-05T17:00:00Z'), row('a', '2027-01-04T17:00:00Z')])
    expect(merged.week.count).toBe(2)  // "a" is already on the server
    expect(merged.week.days.map((d) => d.count)).toEqual([1, 1, 0, 0, 0, 0, 0])
    expect(merged.week.remaining).toBe(1)
  })

  it('reaching the goal offline grows the streak; deleting offline takes it back', () => {
    const reached = withPending(summary({ count: 2, days: days([1, 1, 0, 0, 0, 0, 0]), session_ids: ['a', 'c'] }),
      [row('b', '2027-01-06T08:00:00Z')])
    expect([reached.week.met, reached.streak.current, reached.streak.includes_this_week]).toEqual([true, 3, true])
    const undone = withPending(summary({ count: 3, met: true, remaining: 0, days: days([1, 1, 1, 0, 0, 0, 0]), session_ids: ['a', 'b', 'c'] }, { current: 3, includes_this_week: true }),
      [row('c', '2027-01-06T08:00:00Z', { deleteRequested: true })])
    expect([undone.week.count, undone.week.met, undone.streak.current]).toEqual([2, false, 2])
  })

  it('same-total changes update days and current history, including tombstones with another date', () => {
    const base = { ...summary(), session_days: { a: '2027-01-04' } }
    const merged = withPending(base, [row('a', '2027-01-06T08:00:00Z', { deleteRequested: true }), row('b', '2027-01-05T08:00:00Z')])
    expect(merged.week.count).toBe(1)
    expect(merged.week.days.map((d) => d.count)).toEqual([0, 1, 0, 0, 0, 0, 0])
    expect(merged.week.session_ids).toEqual(['b'])
    expect(merged.history[0]).toMatchObject({ count: 1, current: true })
  })

  it('undoing a new longest streak restores the completed-weeks record', () => {
    const base = { ...summary({ count: 3, met: true, remaining: 0, days: days([1, 1, 1, 0, 0, 0, 0]), session_ids: ['a', 'b', 'c'] }, { current: 3, longest: 3, includes_this_week: true }), completed_longest: 2 }
    const undone = withPending(base, [row('c', '2027-01-06T08:00:00Z', { deleteRequested: true })])
    expect(undone.streak.longest).toBe(2)
    expect(undone.history[0]).toMatchObject({ count: 2, met: false })
  })

  it('a refused workout, or one from another week, does not count', () => {
    const merged = withPending(summary(), [row('x', '2027-01-05T17:00:00Z', { error: 'bad' }), row('y', '2026-12-30T17:00:00Z')])
    expect(merged.week.count).toBe(1)
  })

  it('a workout late on Sunday in New York belongs to that Sunday', () => {
    expect(workoutDay('2027-01-04T04:30:00Z', -300)).toBe('2027-01-03')
    expect(workoutDay('2027-01-04T04:30:00Z', 60)).toBe('2027-01-04')
  })

  it("asks the server by the athlete's own date", () => {
    expect(athleteToday(new Date(2027, 0, 6, 23, 59))).toBe('2027-01-06')
  })
})

describe('the sentence under the week', () => {
  it('is calm in every case', () => {
    expect(streakMessage(summary())?.key).toBe('streak.msg.keepGoing')
    expect(streakMessage(summary({}, { current: 0 }))?.key).toBe('streak.msg.remaining')
    expect(streakMessage(summary({ remaining: 6, days_left: 1 }))?.key).toBe('streak.msg.everyWorkout')
    expect(streakMessage(summary({ met: true, remaining: 0 }, { current: 3 }))).toEqual({ key: 'streak.msg.metStreak', values: { count: 3 } })
    expect(streakMessage(summary({ met: true, remaining: 0 }, { current: 1 }))?.key).toBe('streak.msg.met')
    expect(streakMessage(summary({ target: null }))).toBeNull()
  })
})

let root: Root | null = null
let host: HTMLDivElement

async function settle() {
  for (let i = 0; i < 8; i++) await act(async () => { await new Promise((r) => setTimeout(r, 5)) })
}

async function render(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  root = createRoot(host)
  await act(async () => { root!.render(<QueryClientProvider client={client}><MemoryRouter>{node}</MemoryRouter></QueryClientProvider>) })
  await settle()
  return client
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  localStorage.clear()
  identity.ownerId = 'u'
  identity.sessionId = 'login-a'
  server.calls = []
  server.fail = false
  outbox.rows = []
  haptics.impact.mockClear()
  window.matchMedia = vi.fn(() => ({ matches: false })) as unknown as typeof window.matchMedia
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  if (root) act(() => root!.unmount())
  root = null
  host.remove()
})

describe('the line on the home screen', () => {
  it('shows the streak and one sentence, and leads to Progress', async () => {
    server.summary = summary()
    await render(<StreakLine ownerId="u" />)
    expect(server.calls[0]).toMatch(/^GET \/progress\/streak\/ \{"today":"\d{4}-\d{2}-\d{2}"\}$/)
    expect(host.querySelector('a')!.getAttribute('href')).toBe('/napredak')
    expect(host.textContent).toContain('streak.weeks(2)')
    expect(host.textContent).toContain('streak.msg.keepGoing')
  })

  it('without a goal leads to where one is set, also right after stopping one', async () => {
    for (const goal of [{ ...summary({ target: null, remaining: null }), goal: null }, { ...summary(), goal: null }]) {
      server.summary = goal
      await render(<StreakLine ownerId="u" />)
      expect(host.querySelector('a')!.getAttribute('href')).toBe('/napredak#nedeljni-cilj')
      expect(host.textContent).toContain('streak.setPrompt')
      act(() => root!.unmount())
      root = null
    }
  })

  it('a reached goal taps the phone once per week, and not with reduced motion', async () => {
    server.summary = summary({ count: 3, met: true, remaining: 0 }, { current: 3, includes_this_week: true })
    await render(<StreakLine ownerId="u" />)
    expect(haptics.impact).toHaveBeenCalledTimes(1)
    act(() => root!.unmount())
    await render(<StreakLine ownerId="u" />)
    expect(haptics.impact).toHaveBeenCalledTimes(1)
    localStorage.clear()
    act(() => root!.unmount())
    window.matchMedia = vi.fn(() => ({ matches: true })) as unknown as typeof window.matchMedia
    await render(<StreakLine ownerId="u" />)
    expect(haptics.impact).toHaveBeenCalledTimes(1)
  })
})

describe('the week tile on the home screen', () => {
  it('shows workouts against the goal and a bar for each day', async () => {
    server.summary = summary()
    await render(<WeekTile ownerId="u" />)
    expect(host.querySelector('a')!.getAttribute('href')).toBe('/napredak')
    expect(host.textContent).toContain('1/3')
    expect(host.querySelectorAll('li')).toHaveLength(7)
  })

  it('while loading shows a busy placeholder, not an empty card', async () => {
    const { api } = await import('../../lib/api')
    vi.mocked(api.get).mockImplementationOnce(() => new Promise(() => {}))
    await render(<WeekTile ownerId="u" />)
    expect(host.querySelector('[aria-busy="true"]')).not.toBeNull()
  })

  it('a failed request says so and can be retried', async () => {
    server.fail = true
    await render(<WeekTile ownerId="u" />)
    expect(host.querySelector('[role="alert"]')!.textContent).toContain('errors.loadFailed')
    server.fail = false
    server.summary = summary()
    const retry = [...host.querySelectorAll('button')].find((b) => b.textContent === 'common.retry')!
    await act(async () => { retry.click() })
    await settle()
    expect(host.textContent).toContain('1/3')
  })
})

describe('the progress section', () => {
  const openChange = async () => {
    const button = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('streak.changeShort'))!
    await act(async () => { button.click() })
  }

  it('shows current and longest streak, the weeks before with the oldest first, and the goal history in the panel', async () => {
    server.summary = summary()
    await render(<WeeklyStreakSection ownerId="u" />)
    expect(host.textContent).toContain('streak.currentLabel')
    expect(host.textContent).toContain('streak.weeks(5)')
    const bars = [...host.querySelectorAll('li[aria-label]')].map((li) => li.getAttribute('aria-label'))
    expect(bars.at(-2)).toContain('3/3 ✓')
    await openChange()
    expect(document.body.textContent).toContain('streak.goalChanges(1)')
  })

  it('without a goal offers one, prefilled from the starting questions, and saves it', async () => {
    server.summary = { ...summary({ target: null, remaining: null }), goal: null, suggested_target: 4 }
    await render(<WeeklyStreakSection ownerId="u" />)
    expect(host.querySelector('output')!.textContent).toContain('4')
    const plus = host.querySelector('button[aria-label="streak.more"]') as HTMLButtonElement
    await act(async () => { plus.click() })
    const set = [...host.querySelectorAll('button')].find((b) => b.textContent === 'streak.set')!
    await act(async () => { set.click() })
    await settle()
    expect(server.calls.find((c) => c.startsWith('PUT'))).toMatch(/^PUT \/progress\/weekly-goal\/ \{"target":5,"today":"\d{4}-\d{2}-\d{2}"\}$/)
  })

  it('offers goal creation in progress after stopping during the week', async () => {
    server.summary = { ...summary(), goal: null }
    await render(<WeeklyStreakSection ownerId="u" />)
    expect([...host.querySelectorAll('button')].some((b) => b.textContent === 'streak.set')).toBe(true)
    expect(host.textContent).not.toContain('streak.stop')
  })

  it('changing the goal sends the new value only after a change', async () => {
    server.summary = summary()
    await render(<WeeklyStreakSection ownerId="u" />)
    await openChange()
    const saveButton = () => [...document.body.querySelectorAll('button')].find((b) => b.textContent === 'common.save')
    expect(saveButton()).toBeUndefined()
    const fewer = [...document.body.querySelectorAll('[role="dialog"] button[aria-label="streak.less"]')].at(-1) as HTMLButtonElement
    await act(async () => { fewer.click() })
    await act(async () => { saveButton()!.click() })
    await settle()
    expect(server.calls.find((c) => c.startsWith('PUT'))).toContain('"target":2')
  })
})

describe('weekly goal authentication isolation', () => {
  it.each(['put', 'delete'] as const)('a late %s cannot repopulate the cache after logout and login', async (method) => {
    let respond!: (response: { data: StreakSummary }) => void
    const pending = new Promise<{ data: StreakSummary }>((resolve) => { respond = resolve })
    vi.mocked(api[method]).mockImplementationOnce(() => pending as never)
    function Mutation() {
      const set = useSetWeeklyGoal()
      const stop = useStopWeeklyGoal()
      return <button onClick={() => method === 'put' ? set.mutate(4) : stop.mutate()}>submit</button>
    }
    const client = await render(<Mutation />)
    await act(async () => { host.querySelector('button')!.click() })
    await settle()
    expect(api[method]).toHaveBeenCalled()
    // A different login (even the same account) must not receive an old response.
    identity.ownerId = method === 'put' ? 'other' : 'u'
    identity.sessionId = 'login-b'
    client.clear()
    await act(async () => { respond({ data: summary() }); await pending })
    await settle()
    expect(client.getQueriesData({ queryKey: ['progress', 'streak'] })).toEqual([])
  })

  it('a successful change populates only the initiating account and login key', async () => {
    server.summary = summary()
    function Mutation() {
      const set = useSetWeeklyGoal()
      return <button onClick={() => set.mutate(3)}>submit</button>
    }
    const client = await render(<Mutation />)
    await act(async () => { host.querySelector('button')!.click() })
    await settle()
    expect(client.getQueryData(['progress', 'streak', 'u', 'login-a', '2027-01-06'])).toEqual(server.summary)
    expect(client.getQueryData(['progress', 'streak', 'other', 'login-b', '2027-01-06'])).toBeUndefined()
  })
})
