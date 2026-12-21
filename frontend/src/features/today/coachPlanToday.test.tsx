// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'

import type { Routine } from '../training/api'

const server = vi.hoisted(() => ({ plan: '' as unknown, routines: [] as unknown[] }))
const start = vi.hoisted(() => vi.fn())
vi.mock('../../lib/api', () => ({
  api: { get: vi.fn(async (url: string) => {
    if (url === '/coach/plan/') return { data: server.plan }
    if (url === '/training/routines/') return { data: server.routines }
    if (url === '/training/program/') return { data: { program: null } }
    if (url === '/training/schedule/') return { data: { days: [] } }
    return { data: [] }
  }) },
  errorMessage: () => 'greška',
}))
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ me: { id: 'u1', email: 'a@b.c', profile: { display_name: 'Ana', is_coach: false, tracks_training: true, tracks_nutrition: false } } }) }))
vi.mock('../workout/useStartWorkout', () => ({ useStartWorkout: () => start }))
vi.mock('../workout/outbox', () => ({ usePendingSessions: () => [] }))
vi.mock('../workout/api', () => ({ useSessions: () => ({ data: { pages: [[]] } }) }))
vi.mock('../workout/ActiveWorkoutBanner', () => ({ ActiveWorkoutBanner: () => null }))
vi.mock('../progress/streakApi', () => ({ useStreak: () => ({}) }))
vi.mock('../progress/WeeklyGoal', () => ({ WeekTile: () => null }))
vi.mock('../progress/api', () => ({ useMeasurements: () => ({ data: [] }), useAddMeasurement: () => ({}) }))
vi.mock('../diary/store', () => ({ useDiaryDay: () => ({ day: undefined, offline: false }) }))
vi.mock('../coach/SpaceSwitch', () => ({ SpaceSwitch: () => null }))
vi.mock('../../components/LanguageMenu', () => ({ LanguageMenu: () => null }))

import i18n from '../../i18n'
import { TodayPage } from './TodayPage'

const upper = {
  id: 'upper', name: 'Upper', notes: '', created_at: '', updated_at: '',
  exercises: [{ exercise: { id: 'bench', name: 'Potisak', measurement: 'weight_reps' }, rest_seconds: 90, notes: '', sets: [{ set_type: 'working', reps_min: 8, reps_max: 8, weight_kg: '60.00', duration_seconds: null, distance_m: null }] }],
}
const plan = (weeks: number, changes: unknown[]) => ({
  id: 'p', current_version_id: 'v', today: { weekday: 0, routine: { id: 'upper', name: 'Upper', exercises: [] }, week: 2, changes },
  versions: [{ id: 'v', state: 'current', program_weeks: Array.from({ length: weeks }, () => []), days: [] }],
})
let host: HTMLDivElement
let root: Root
const open = async () => {
  await act(async () => root.render(
    <QueryClientProvider client={new QueryClient()}><MemoryRouter><TodayPage /></MemoryRouter></QueryClientProvider>,
  ))
  for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 3)) })
}
const press = () => act(async () => { [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Upper'))!.click() })

beforeAll(async () => { await i18n.changeLanguage('sr') })
beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  server.plan = ''
  server.routines = [upper]
  start.mockReset()
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

it('works without a coach: the server answers with an empty body', async () => {
  await open()
  expect(host.textContent).toContain('Upper')
  // The day's list: the workout still to do and the weight not logged yet.
  expect(host.textContent).toContain('Tvoj dan')
  expect(host.textContent).toContain('0/2')
  expect(host.textContent).toContain('Upiši jutarnju težinu')
  await press()
  expect(start).toHaveBeenCalledWith(upper, { planFirst: false })
})

it("starts the coach's workout with this week's numbers", async () => {
  server.plan = plan(3, [{ exercise_id: 'bench', reps: 0, sets: 0, seconds: 0, weight_kg: '2.50' }])
  await open()
  expect(host.textContent).toContain('Po planu trenera danas · Nedelja 2')
  await press()
  const [routine, options] = start.mock.calls[0] as [Routine, unknown]
  expect([routine.id, routine.exercises[0].sets[0].weight_kg, options]).toEqual(['upper', '62.50', { planFirst: true }])
})

it("this week's words of the coach's program come with the workout: a tempo on its exercise, a deload on the day", async () => {
  const day = { id: 'upper', name: 'Upper', notes: 'Deload', exercises: [{ exercise_id: 'bench', name: 'Potisak', name_en: '', measurement: 'weight_reps', rest_seconds: 90, notes: 'Tempo 3-1-1-0', sets: [] }] }
  server.plan = { ...plan(3, [{ exercise_id: 'bench', routine_id: 'upper', occurrence: null, reps: 0, sets: 0, seconds: 0, weight_kg: '2.50' }]), today: { weekday: 0, routine: day, week: 2, changes: [{ exercise_id: 'bench', routine_id: 'upper', occurrence: null, reps: 0, sets: 0, seconds: 0, weight_kg: '2.50' }] } }
  await open()
  await press()
  const [routine] = start.mock.calls[0] as [Routine, unknown]
  expect([routine.notes, routine.exercises[0].notes, routine.exercises[0].sets[0].weight_kg]).toEqual(['Deload', 'Tempo 3-1-1-0', '62.50'])
})

it("a coach's program of one week brings its notes too", async () => {
  const day = { id: 'upper', name: 'Upper', notes: 'Kružno', exercises: [{ exercise_id: 'bench', name: 'Potisak', name_en: '', measurement: 'weight_reps', rest_seconds: 90, notes: 'Tempo 3-1-1-0', sets: [] }] }
  server.plan = { ...plan(1, []), today: { weekday: 0, routine: day, week: 1, changes: [] } }
  await open()
  await press()
  const [routine] = start.mock.calls[0] as [Routine, unknown]
  expect([routine.notes, routine.exercises[0].notes, routine.exercises[0].sets[0].weight_kg]).toEqual(['Kružno', 'Tempo 3-1-1-0', '60.00'])
})

it('a plan with the same week all along, also from an older server, offers what the coach prescribed first', async () => {
  server.plan = { ...plan(1, []), versions: [{ id: 'v', state: 'current', days: [] }] }
  await open()
  expect(host.textContent).not.toContain('Nedelja 2')
  await press()
  expect(start).toHaveBeenCalledWith(upper, { planFirst: true })
})

it('uses the exact next sequential slot and frozen prescription, not the calendar routine', async () => {
  const slot = { version_id: 'v', index: 0 }
  const sets = [{ ...upper.exercises[0].sets[0], weight_kg: '65.00' }]
  server.routines = [{ ...upper, exercises: upper.exercises.map((e) => ({ ...e, exercise: { ...e.exercise, load_mode: 'total' } })) }]
  server.plan = { ...plan(2, []), today: { weekday: 0, week: 1, assigned_slot: slot,
    routine: { id: 'upper', name: 'Upper', notes: 'Coach notes', exercises: [{ exercise_id: 'bench', measurement: 'weight_reps', load_mode: 'total', rest_seconds: 90, notes: '', sets }] } },
    versions: [{ id: 'v', state: 'current', sequential: true, sequence_index: 0, next_weekday: 0, program_weeks: [[], []], days: [] }] }
  await open()
  expect(host.textContent).toContain('Nedelja 1')
  await press()
  const [routine, options] = start.mock.calls[0] as [Routine, unknown]
  expect(routine.assigned_slot).toEqual(slot)
  expect(routine.exercises[0].sets[0].weight_kg).toBe('65.00')
  expect(options).toEqual({ planFirst: true })
})

it('does not fall back to arbitrary routines after a sequential program is completed', async () => {
  server.plan = { ...plan(2, []), today: { weekday: 0, week: 2, routine: null },
    versions: [{ id: 'v', state: 'current', sequential: true, sequence_complete: true, program_weeks: [[], []], days: [] }] }
  await open()
  expect(host.textContent).toContain('Dodeljeni program je završen.')
  expect(host.textContent).not.toContain('Upper')
})

it("tells the client about a coach's program that starts on a later day", async () => {
  server.plan = { id: 'p', current_version_id: null, today: null,
    versions: [{ id: 'next', state: 'upcoming', name: 'Snaga 4 nedelje', valid_from: '2026-12-28', program_weeks: [[], []], days: [] }] }
  await open()
  expect(host.textContent).toContain('novi program od trenera „Snaga 4 nedelje“')
  expect(host.querySelector('a[href="/trening/od-trenera/next"]')).not.toBeNull()
  // Until then the client's own workouts still lead the day.
  expect(host.textContent).toContain('Upper')
})
