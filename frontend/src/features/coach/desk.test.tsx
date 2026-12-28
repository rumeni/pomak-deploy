// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const server = vi.hoisted(() => ({
  get: {} as Record<string, unknown>,
  sent: [] as { method: string; url: string; body: Record<string, unknown> }[],
  fail: 0,
}))
vi.mock('../../lib/api', () => {
  const write = (method: string) => async (url: string, body: Record<string, unknown> = {}) => {
    server.sent.push({ method, url, body })
    if (server.fail > 0) { server.fail -= 1; throw new Error('lost') }
    return { data: url.includes('/series/') ? { booked: [], taken: [] } : {} }
  }
  return {
    api: {
      get: async (url: string) => { if (!(url in server.get)) throw new Error(`unexpected GET ${url}`); const x = server.get[url]; if (x instanceof Error) throw x; return { data: x } },
      post: write('post'), put: write('put'), patch: write('patch'), delete: write('delete'),
    },
    errorMessage: (e: unknown) => String(e),
  }
})
vi.mock('react-i18next', () => {
  const t = (key: string, o?: Record<string, unknown>) => (o && Object.keys(o).length ? `${key}(${Object.values(o).join(',')})` : key)
  return { useTranslation: () => ({ t, i18n: { language: 'sr' } }), initReactI18next: { type: '3rdParty', init: () => {} } }
})
vi.mock('./chat/CoachTools', () => ({ BulkMessageSheet: ({ initial }: { initial: string[] }) => <p>{`to:${initial.join()}`}</p> }))
vi.mock('./SpaceSwitch', () => ({ CoachHeader: () => null }))
vi.mock('../schedule/BookingStatusChip', () => ({ BookingStatusChip: () => null }))
vi.mock('../schedule/ZoneNote', () => ({ ZoneNote: () => null }))
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ me: { id: 'u1', profile: {} } }) }))

import { CoachCalendarPage } from '../schedule/CoachCalendarPage'
import { dayKey, zonedMoment } from '../schedule/time'
import { BusinessPage } from './BusinessPage'
import { ClientList } from './ClientList'
import { fetchClientFile } from './deskApi'
import { GoalSuggestions } from './MyCoachTasks'
import { Payments } from './Payments'
import { WeekFeedbackForm } from './WeekFeedbackForm'
import type { ClientRow } from './api'
import { toISODate } from '../../lib/format'

let root: Root
let host: HTMLDivElement
let qc: QueryClient

const settle = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise((r) => setTimeout(r, 2)) }) }
async function show(node: React.ReactNode) {
  await act(async () => { root.render(<QueryClientProvider client={qc}><MemoryRouter>{node}</MemoryRouter></QueryClientProvider>) })
  await settle()
}
const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === text)!
const click = async (element: HTMLElement) => { await act(async () => { element.click() }); await settle() }
async function type(selector: string, value: string) {
  const field = host.querySelector(selector) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
  const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement : field instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto.prototype, 'value')!.set!.call(field, value)
    field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  })
}
const sent = (part: string) => server.sent.filter((x) => x.url.includes(part))

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  Object.assign(server, { get: {}, sent: [], fail: 0 })
  qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove(); qc.clear(); vi.unstubAllGlobals() })

const CONNECTED = '2026-11-01T10:00:00Z'
const row = (id: string, name: string) => ({
  id: `conn-${id}`, client: { id, name }, status: 'active', access_version: 1, connected_at: CONNECTED, last_workout_at: null,
  workouts_7d: 0, unread_messages: 0, share_measurements: true, share_nutrition: true, share_readiness: true,
}) as unknown as ClientRow

describe('several clients at once', () => {
  const rows = [row('a', 'Ana'), row('b', 'Boris'), row('c', 'Ceca')]
  const list = <ClientList clients={rows} paused={false} query="" view={{ filter: null, sort: 'name', tag: null }} onView={() => {}} onInvite={() => {}} />

  it('a message or a program goes to exactly the chosen ones', async () => {
    server.get['/coach/dashboard/'] = { role: 'coach', clients: rows, archived_clients: [], server_time: '2026-12-16T11:00:00Z' }
    server.get['/coach/board/'] = { server_time: '2026-12-16T11:00:00Z', periods: {}, clients: [] }
    await show(list)
    await click(button('desk.bulk.start'))
    await click(host.querySelector('input[aria-label="Ana"]')!)
    await click(host.querySelector('input[aria-label="Ceca"]')!)
    expect(host.textContent).toContain('desk.bulk.chosen(2)')
    expect(host.querySelector('a[href^="/trener/programi/dodela"]')!.getAttribute('href')).toBe('/trener/programi/dodela?klijenti=a,c')
    await click(button('desk.bulk.message'))
    expect(host.textContent).toContain('to:a,c')
    expect(server.sent).toEqual([])
  })

  it('without the board the list still works and says the statuses are missing', async () => {
    server.get['/coach/dashboard/'] = { role: 'coach', clients: rows, archived_clients: [], server_time: '2026-12-16T11:00:00Z' }
    server.get['/coach/board/'] = new Error('500')
    await show(list)
    expect(host.textContent).toContain('Boris')
    expect(host.textContent).toContain('desk.boardFailed')
  })
})

describe('the review of a week', () => {
  const onDirty = vi.fn()
  const form = <WeekFeedbackForm clientId="a" monday="2026-12-07" connectionId="conn-a" feedback={null} onDirty={onDirty} />

  it('a retry sends the same message, and the next comment is another one', async () => {
    await show(form)
    await type('#week-comment', 'Odlično')
    server.fail = 1
    await click(button('desk.feedback.mark'))
    await click(button('desk.feedback.mark'))
    const [first, retry] = sent('/weeks/2026-12-07/reviewed/')
    expect(first.body).toMatchObject({ connection_id: 'conn-a', comment: 'Odlično' })
    expect(retry.body.message_id).toBe(first.body.message_id)
    await type('#week-comment', 'Još nešto')
    await click(button('desk.feedback.mark'))
    expect(sent('/reviewed/')[2].body.message_id).not.toBe(first.body.message_id)
  })

  it('says while it holds unsaved words, so leaving can ask', async () => {
    await show(form)
    expect(onDirty).toHaveBeenLastCalledWith(false)
    await type('#week-steps', 'Kraći trening')
    expect(onDirty).toHaveBeenLastCalledWith(true)
    await type('#week-steps', '')
    expect(onDirty).toHaveBeenLastCalledWith(false)
  })

  it('can be marked without a word', async () => {
    await show(form)
    await click(button('desk.feedback.mark'))
    expect(sent('/reviewed/')[0].body).toEqual({ connection_id: 'conn-a', next_steps: '' })
  })
})

describe('goals the coach suggests', () => {
  const proposal = { id: 'p1', kind: 'workouts_per_week', target_value: '4', target_date: null, note: '', status: 'pending', created_at: CONNECTED }
  const goal = { id: 'g1', kind: 'workouts_per_week', status: 'active', target_value: '3' }
  const setup = (connection: string, goals: unknown[]) => {
    server.get['/coach/dashboard/'] = { role: 'client', connection: { id: 'conn-a' }, assignments: [], archived: [] }
    server.get['/coach/goal-proposals/'] = { connection_id: connection, coach_name: 'Vlada', proposals: [proposal] }
    server.get['/schedule/settings/'] = {}
    server.get['/progress/goals/'] = goals
  }

  it('an own goal is closed only after the client confirms', async () => {
    setup('conn-a', [goal])
    const confirm = vi.fn(() => false)
    vi.stubGlobal('confirm', confirm)
    await show(<GoalSuggestions />)
    await click(button('desk.goals.accept'))
    expect(confirm).toHaveBeenCalledOnce()
    expect(server.sent).toEqual([])
    confirm.mockReturnValue(true)
    await click(button('desk.goals.accept'))
    expect(sent('/coach/goal-proposals/p1/answer/')[0].body).toEqual({ accept: true, replace: true })
  })

  it('a suggestion of an earlier collaboration does not show', async () => {
    setup('conn-old', [])
    await show(<GoalSuggestions />)
    expect(host.textContent).toBe('')
  })
})

it('a refused file keeps the words of the server', async () => {
  const refused = Object.assign(new Error('409'), { response: { status: 409, data: new Blob([JSON.stringify({ code: 'collaboration_changed' })]) } })
  server.get['/coach/clients/a/export/'] = refused
  await expect(fetchClientFile('a', { kind: 'report' })).rejects.toMatchObject({ response: { data: { code: 'collaboration_changed' } } })
})

describe('the calendar', () => {
  // Noon of the schedule's own day: around midnight the machine's date can be another one.
  const at = new Date(zonedMoment(dayKey(new Date()), '12:00')).toISOString()
  const booking = {
    id: 'b1', connection_id: 'conn-a', client: { id: 'a', name: 'Ana' }, session_type: { id: 't1', name: 'Trening', duration_minutes: 60 },
    starts_at: at, ends_at: new Date(Date.parse(at) + 3_600_000).toISOString(), status: 'confirmed', note: '', cancel_reason: '', expired: false,
    can_cancel: true, can_move: true, can_record: true, attendance: '', package: { id: 'k1', name: 'Deset' }, charged: false,
  }
  beforeEach(() => {
    const empty = { bookings: [booking], exceptions: [] }
    server.get['/coach/dashboard/'] = { role: 'coach', clients: [row('a', 'Ana')], archived_clients: [], server_time: at }
    server.get['/schedule/calendar/'] = empty
    server.get['/schedule/session-types/'] = [{ id: 't1', name: 'Trening', duration_minutes: 60, mode: 'in_person' }]
  })

  it('a client who did not come uses the session unless the coach gives it back', async () => {
    vi.stubGlobal('confirm', () => false)
    await show(<CoachCalendarPage />)
    await click(button('desk.calendar.markNoShow'))
    expect(sent('/schedule/bookings/b1/attendance/')[0].body).toEqual({ attendance: 'no_show', release: false })
  })

  it('moving says which time the coach saw', async () => {
    await show(<CoachCalendarPage />)
    await click(button('desk.calendar.move'))
    expect(button('desk.calendar.saveMove').disabled).toBe(true)
    await type('[name="move-time-b1"]', '18:00')
    await click(button('desk.calendar.saveMove'))
    expect(sent('/schedule/bookings/b1/move/')[0].body.expected_start).toBe(at)
  })

  it('one day at a time shows only that day', async () => {
    await show(<CoachCalendarPage />)
    await click(button('desk.calendar.day'))
    expect(host.textContent).toContain('Ana')
    await click(host.querySelector('[aria-label="desk.calendar.nextDay"]')!)
    expect(host.textContent).not.toContain('Ana')
  })

  it('a weekly series keeps its ids on a retry', async () => {
    await show(<CoachCalendarPage />)
    await click([...host.querySelectorAll('button')].find((b) => /newBooking|addBooking|book/i.test(b.textContent ?? ''))!)
    const selects = [...host.querySelectorAll('select')]
    selects.forEach((s, i) => s.setAttribute('data-n', String(i)))
    const n = (test: (s: HTMLSelectElement) => boolean) => `[data-n="${selects.findIndex(test)}"]`
    await type(n((s) => [...s.options].some((o) => o.value === 'conn-a')), 'conn-a')
    await type(n((s) => [...s.options].some((o) => o.value === '4')), '4')
    server.fail = 1
    await click(button('schedule.calendar.book'))
    await click(button('schedule.calendar.book'))
    const [first, retry] = sent('/schedule/bookings/series/')
    expect(first.body.ids).toHaveLength(4)
    expect(retry.body.ids).toEqual(first.body.ids)
  })
})

describe('payment notes', () => {
  const row = {
    id: 'p1', connection_id: 'ca', client: { id: 'a', name: 'Ana' }, ended: false, description: 'Mart', amount: '100.00', paid: '40.00', currency: 'EUR', status: 'partial',
    period_from: null, period_to: null, due_on: null, paid_on: '2026-01-10', overdue: false, note: '', created_at: CONNECTED,
  }
  const edit = async () => {
    server.get['/coach/payments/'] = [row]
    server.get['/coach/dashboard/'] = { role: 'coach', clients: [] }
    await show(<Payments connectionId="ca" />)
    await click(button('desk.payments.edit'))
  }
  const saved = async () => { await click([...document.querySelectorAll('button')].find((b) => b.textContent === 'common.save')!); return sent('/coach/payments/p1/')[0].body }
  const field = (name: string) => document.querySelector(`[name="${name}"]`) as HTMLInputElement

  it('a further instalment is dated today, not with the day of the one before', async () => {
    await edit()
    await type('[name="payment-paid"]', '100')
    expect(field('payment-paid-on').value).toBe(toISODate(new Date()))
    expect(await saved()).toMatchObject({ paid: '100', paid_on: toISODate(new Date()) })
  })

  it('the date stays when nothing more was received, and the coach can choose his own', async () => {
    await edit()
    await type('[name="payment-paid"]', '30')
    expect(field('payment-paid-on').value).toBe('2026-01-10')
    await type('[name="payment-paid-on"]', '2026-02-05')
    await type('[name="payment-paid"]', '100')
    expect(await saved()).toMatchObject({ paid: '100', paid_on: '2026-02-05' })
  })
})

describe('packages and services', () => {
  it('a package that starts later is shown with its start, not as a client without one', async () => {
    const none = { package: null, service: null, next_package: null }
    server.get['/coach/business/'] = { money: [], clients: [
      { client_id: 'a', connection_id: 'ca', name: 'Ana', ...none, next_package: { name: 'Novi', total: 10, valid_from: '2027-01-15' } },
      { client_id: 'b', connection_id: 'cb', name: 'Marko', ...none },
    ] }
    await show(<BusinessPage />)
    const list = (heading: string) => [...host.querySelectorAll('li')].filter((li) => li.closest('section, .app-card')?.textContent?.includes(heading)).map((li) => li.textContent).join()
    expect(list('desk.business.running')).toMatch(/Ana.*desk\.business\.nextPackage\(Novi,/)
    expect(list('desk.business.nothing')).toContain('Marko')
    expect(list('desk.business.nothing')).not.toContain('Ana')
  })
})
