// @vitest-environment happy-dom
// "+ Meal" on Today offers the same meals as the day's diary (PR #171): a switched-off meal shows
// when the day's plan has it or it already has food.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'

const day = vi.hoisted(() => ({ entries: [] as { meal: string }[], planned: [] as string[] }))
vi.mock('../../lib/api', () => ({
  api: { get: vi.fn(async (url: string) => ({ data: url === '/training/program/' ? { program: null } : url === '/training/schedule/' ? { days: [] } : [] })) },
  errorMessage: () => 'greška',
}))
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ me: { id: 'u1', email: 'a@b.c', profile: { display_name: 'Ana', is_coach: false, tracks_training: false, tracks_nutrition: true, meals: null } } }) }))
vi.mock('../workout/useStartWorkout', () => ({ useStartWorkout: () => vi.fn() }))
vi.mock('../workout/outbox', () => ({ usePendingSessions: () => [] }))
vi.mock('../workout/api', () => ({ useSessions: () => ({ data: { pages: [[]] } }) }))
vi.mock('../workout/ActiveWorkoutBanner', () => ({ ActiveWorkoutBanner: () => null }))
vi.mock('../progress/streakApi', () => ({ useStreak: () => ({}) }))
vi.mock('../progress/WeeklyGoal', () => ({ WeekTile: () => null }))
vi.mock('../progress/api', () => ({ useMeasurements: () => ({ data: [] }), useAddMeasurement: () => ({}) }))
vi.mock('../diary/store', () => ({
  useDiaryDay: () => ({
    day: { date: '2026-12-17', status: null, target: null, entries: day.entries.map((e, i) => ({ id: `e${i}`, meal: e.meal, kcal: '100', protein_g: '1', carbs_g: '1', fat_g: '1' })) },
    offline: false,
  }),
}))
vi.mock('../diary/plannedMeals', () => ({ usePlannedMeals: () => day.planned }))
vi.mock('../coach/SpaceSwitch', () => ({ SpaceSwitch: () => null }))
vi.mock('../../components/LanguageMenu', () => ({ LanguageMenu: () => null }))

import i18n from '../../i18n'
import { TodayPage } from './TodayPage'

let host: HTMLDivElement
let root: Root

/** The meal names "+ Meal" offers. */
async function offered(): Promise<string[]> {
  await act(async () => root.render(
    <QueryClientProvider client={new QueryClient()}><MemoryRouter><TodayPage /></MemoryRouter></QueryClientProvider>,
  ))
  for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 3)) })
  const add = host.querySelector<HTMLButtonElement>(`button[aria-label="${i18n.t('today.addMeal')}"]`)!
  await act(async () => { add.click() })
  const sheet = document.querySelector('[role="dialog"]')!
  return [...sheet.querySelectorAll('li button')].map((b) => b.querySelector('span')!.textContent ?? '')
}

beforeAll(async () => { await i18n.changeLanguage('sr') })
beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  day.entries = []
  day.planned = []
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

it('offers the meals that are switched on', async () => {
  expect(await offered()).toHaveLength(4)
})

it('also offers a switched-off meal the plan has for the day', async () => {
  day.planned = ['meal5']
  const names = await offered()
  expect(names).toHaveLength(5)
  expect(names[4]).toBe('Obrok 5')
})

it('also offers a switched-off meal that already has food', async () => {
  day.entries = [{ meal: 'meal6' }]
  const names = await offered()
  expect(names).toHaveLength(5)
  expect(names[4]).toBe('Obrok 6')
})
