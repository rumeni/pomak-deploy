// @vitest-environment happy-dom
// Turning off "Ask me before every workout" on the check-in applies to the next workouts; the
// check-in on screen stays until the person skips it or starts.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import type { ActiveWorkout } from './model'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}))
vi.mock('./restNotification', () => ({
  cancelRestEnd: vi.fn(), restEndedFeedback: vi.fn(), scheduleRestEnd: vi.fn(),
  restNotificationAction: () => ({ cancel: false, schedule: null }),
}))
vi.mock('./previous', () => ({ loadPrevious: vi.fn() }))
vi.mock('../../i18n', () => ({ default: { language: 'sr-Latn' } }))
vi.mock('../training/ExercisePicker', () => ({ ExercisePicker: () => null }))
vi.mock('../training/ExerciseHeading', () => ({ ExerciseHeading: ({ children }: { children?: unknown }) => children ?? null }))
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ me: null }) }))
vi.mock('../coach/inboxApi', () => ({ useMyInstructions: () => ({ data: undefined }) }))
vi.mock('@tanstack/react-query', async (original) => ({ ...(await original<object>()), useQueryClient: () => ({ getQueryData: () => undefined }) }))

const store = vi.hoisted(() => ({ value: null as unknown }))
vi.mock('./store', () => ({ usePersistentWorkout: () => store.value }))

import { asksCheckIn } from './checkInPreference'
import { ActiveWorkoutPage } from './ActiveWorkoutPage'

const workout = (id: string): ActiveWorkout => ({
  id, routineId: null, name: 'Snaga A', startedAt: '2026-11-17T10:00:00Z',
  planSnapshot: null, previous: {}, rest: null, exercises: [],
})

let host: HTMLDivElement
let root: Root
const show = async (id: string) => {
  store.value = { loaded: true, conflict: false, update: vi.fn(), flush: vi.fn(), row: { slot: 'u1', ownerId: 'u1', workout: workout(id) } }
  await act(async () => root.render(<MemoryRouter><ActiveWorkoutPage /></MemoryRouter>))
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  localStorage.clear()
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

it('keeps the check-in open after turning the question off, and skips it next time', async () => {
  await show('w1')
  expect(host.textContent).toContain('readiness.start')
  const box = host.querySelector<HTMLInputElement>('input[type="checkbox"]')!
  expect(box.checked).toBe(true)
  await act(async () => { box.click() })
  expect(asksCheckIn('u1')).toBe(false)
  expect(host.textContent).toContain('readiness.start')
  expect(host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(false)
  await show('w2')
  // Straight to the workout: no check-in step (its Start button) this time.
  expect(host.textContent).not.toContain('readiness.start')
})
