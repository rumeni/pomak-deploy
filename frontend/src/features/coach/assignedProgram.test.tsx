// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'

import type { Routine } from '../training/api'
import type { PlanVersion } from './plansApi'

const server = vi.hoisted(() => ({ state: 'upcoming', requested: [] as string[], incompatible: false, wrongMode: false, legacy: false, perSide: false, sequential: false, nextWeekday: 0 }))
const start = vi.hoisted(() => vi.fn(async () => undefined))
vi.mock('../../lib/api', () => ({ api: { get: vi.fn(async (url: string) => {
  server.requested.push(url)
  if (url === '/coach/plan/') return { data: { id: 'plan', today: null, current_version_id: server.state === 'current' ? 'v1' : null, versions: [{ ...version, state: server.state, ...(server.sequential ? { sequential: true, next_weekday: server.nextWeekday, sequence_index: 3 } : {}) }] } }
  if (url === '/coach/plan/v1/weeks/2/') return { data: { week: 2, days: [{ weekday: 0, routine: server.legacy ? { ...prescription, exercises: prescription.exercises.map((e) => ({ ...e, load_mode: undefined })) } : server.perSide ? { ...prescription, exercises: prescription.exercises.map((e) => ({ ...e, load_mode: 'per_side', unilateral: true })) } : prescription }] } }
  if (url === '/training/routines/') return { data: [{ ...source, exercises: source.exercises.map((e) => ({ ...e, exercise: { ...e.exercise, measurement: server.incompatible ? 'duration' : e.exercise.measurement, load_mode: server.wrongMode ? 'per_side' : e.exercise.load_mode } })) }] }
  throw new Error(url)
}) } }))
vi.mock('./guard', () => ({ useClientGuard: () => ({ state: 'ok' }) }))
vi.mock('../workout/useStartWorkout', () => ({ useStartWorkout: () => start }))

import i18n from '../../i18n'
import { AssignedProgramPage } from './AssignedProgramPage'

const prescription = {
  id: 'r1', name: 'PUSH', notes: 'Kontrolisan tempo', exercises: [{
    exercise_id: 'bench', name: 'Potisak', name_en: 'Bench press', measurement: 'weight_reps', load_mode: 'total', unilateral: false,
    rest_seconds: 90, notes: '', sets: [{ set_type: 'working' as const, reps_min: 12, reps_max: 12, weight_kg: '65.00', duration_seconds: null, distance_m: null, rpe: '8.0' }],
  }],
}
const version: PlanVersion = {
  id: 'v1', name: 'P99', reason: '', state: 'upcoming', valid_from: '2026-12-21', valid_until: '2027-01-03',
  weeks: 2, template_id: 't1', created_at: '', week: 2, days: [],
  program_weeks: [[{ weekday: 0, name: 'PUSH' }], [{ weekday: 0, name: 'PUSH' }]],
}
const source: Routine = {
  id: 'r1', name: 'PUSH', notes: '', created_at: '', updated_at: '', from_coach: true,
  exercises: [{ exercise: { id: 'bench', name: 'Potisak', aliases: '', equipment: 'barbell', measurement: 'weight_reps', load_mode: 'total', muscle: 'chest', instructions: '', is_custom: false },
    rest_seconds: 90, notes: '', sets: [{ ...prescription.exercises[0].sets[0], reps_min: 8, reps_max: 8, weight_kg: '50.00' }] }],
}
let root: Root
let host: HTMLDivElement
const settle = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise((r) => setTimeout(r, 2)) }) }
async function tap(label: string) {
  const el = [...host.querySelectorAll<HTMLElement>('a, button, summary')].find((e) => e.textContent?.trim().startsWith(label))
  if (!el) throw new Error(`Missing ${label}: ${host.textContent}`)
  await act(async () => el.click())
  await settle()
}
async function open(path: string) {
  root = createRoot(host)
  await act(async () => root.render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[path]}><Routes>
      <Route path="/trening/od-trenera" element={<AssignedProgramPage />} />
      <Route path="/trening/od-trenera/:version" element={<AssignedProgramPage />} />
      <Route path="/trening/od-trenera/:version/nedelja/:week" element={<AssignedProgramPage />} />
    </Routes></MemoryRouter>
  </QueryClientProvider>))
  await settle()
}
beforeAll(async () => { await i18n.changeLanguage('sr') })
beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  server.state = 'upcoming'; server.requested = []; server.incompatible = false; server.wrongMode = false; server.legacy = false; server.perSide = false; server.sequential = false; server.nextWeekday = 0; start.mockClear()
  host = document.createElement('div'); document.body.appendChild(host)
})
afterEach(() => { act(() => root.unmount()); host.remove() })

it('opens an upcoming program and loads only the selected week, with its prescribed numbers', async () => {
  await open('/trening/od-trenera')
  await tap('Uskoro')
  await tap('Nedelja 2')
  await tap('PUSH')
  expect(host.textContent).toContain('12 pon.')
  expect(host.textContent).toContain('65 kg')
  expect(host.textContent).toContain('RPE 8')
  expect(host.textContent).not.toContain('Započni trening')
  expect(server.requested).toContain('/coach/plan/v1/weeks/2/')
  expect(server.requested).not.toContain('/coach/plan/v1/weeks/1/')
})
it('starts an active-week workout with the frozen prescription rather than the base routine', async () => {
  server.state = 'current'
  await open('/trening/od-trenera/v1/nedelja/2')
  await tap('PUSH')
  await tap('Započni trening')
  const [routine, opts] = start.mock.calls[0] as unknown as [Routine, { planFirst: boolean }]
  expect(routine.exercises[0].sets[0]).toEqual(prescription.exercises[0].sets[0])
  expect(routine.notes).toBe('Kontrolisan tempo')
  expect(opts).toEqual({ planFirst: true })
})

it('does not start a frozen prescription if its exercise measurement type changed', async () => {
  server.state = 'current'
  server.incompatible = true
  await open('/trening/od-trenera/v1/nedelja/2')
  await tap('PUSH')
  expect(host.textContent).toContain('Ovaj trening više nije dostupan za pokretanje')
  expect(host.textContent).not.toContain('Započni trening')
  expect(start).not.toHaveBeenCalled()
})

it('rejects a changed weight entry mode', async () => {
  server.state = 'current'
  server.wrongMode = true
  await open('/trening/od-trenera/v1/nedelja/2')
  await tap('PUSH')
  expect(host.textContent).toContain('Ovaj trening više nije dostupan za pokretanje')
  expect(host.textContent).not.toContain('Započni trening')
})
it('keeps old weighted prescriptions readable without guessing the original load mode', async () => {
  server.state = 'current'
  server.legacy = true
  await open('/trening/od-trenera/v1/nedelja/2')
  await tap('PUSH')
  expect(host.textContent).toContain('65 kg')
  expect(host.textContent).not.toContain('Započni trening')
  expect(host.textContent).toContain('starijoj verziji')
})

it('labels per-side reps and weights in the preview', async () => {
  server.perSide = true
  await open('/trening/od-trenera/v1/nedelja/2')
  await tap('PUSH')
  expect(host.textContent).toContain('12 + 12 pon.')
  expect(host.textContent).toContain('65 kg po strani')
})

it('only starts the next sequential slot from the assigned-week preview', async () => {
  server.state = 'current'
  server.sequential = true
  server.nextWeekday = 2
  await open('/trening/od-trenera/v1/nedelja/2')
  await tap('PUSH')
  expect(host.textContent).not.toContain('Započni trening')
})

it('tags the exact assigned occurrence when starting from the preview', async () => {
  server.state = 'current'
  server.sequential = true
  await open('/trening/od-trenera/v1/nedelja/2')
  await tap('PUSH')
  await tap('Započni trening')
  const [routine] = start.mock.calls[0] as unknown as [Routine]
  expect(routine.assigned_slot).toEqual({ version_id: 'v1', index: 3 })
})
