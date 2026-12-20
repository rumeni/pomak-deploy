// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (key: string, options?: Record<string, unknown>) => (options?.number ? `${key}(${options.number})` : key) }),
}))

import { WeekTable } from './WeekTable'

let root: Root
let host: HTMLDivElement
let original: typeof window.matchMedia

const totals = () => ({ kcal: 500, protein: { value: 30, unknown: 0 }, carbs: { value: 50, unknown: 0 }, fat: { value: 10, unknown: 1 } })

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  original = window.matchMedia
  // A phone: the seven columns would not fit.
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
  window.scrollTo = () => {}
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  window.matchMedia = original
})

it('on a phone shows one day at a time, opened at today, with no table wider than the screen', async () => {
  await act(async () => root.render(
    <WeekTable today={2} rows={['breakfast', 'lunch']} totals={totals} cell={(weekday, meal) => <p>{`cell ${weekday} ${meal}`}</p>} />,
  ))
  expect(host.querySelector('table')).toBeNull()
  const days = [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
  expect(days).toHaveLength(7)
  expect(days[2].getAttribute('aria-selected')).toBe('true')
  expect(days[2].getAttribute('aria-label')).toBe('mySchedule.dayAria.2')
  expect(host.textContent).toContain('cell 2 breakfast')
  expect(host.textContent).toContain('cell 2 lunch')
  expect(host.textContent).toContain('nutritionHub.mealNumber(1)')
  expect(host.textContent).toContain('nutritionHub.mealNumber(2)')
  expect(host.textContent).toContain('nutritionHub.unknownMacro')

  await act(async () => days[4].click())
  expect(days[4].getAttribute('aria-selected')).toBe('true')
  expect(host.textContent).toContain('cell 4 breakfast')
  expect(host.textContent).not.toContain('cell 2 breakfast')
})

it('on a wide screen keeps the seven-column table', async () => {
  window.matchMedia = ((query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
  await act(async () => root.render(
    <WeekTable today={null} rows={['breakfast']} totals={totals} cell={(weekday) => <p>{`cell ${weekday}`}</p>} />,
  ))
  expect(host.querySelectorAll('th')).toHaveLength(7)
  expect(host.querySelector('[role="tab"]')).toBeNull()
})
