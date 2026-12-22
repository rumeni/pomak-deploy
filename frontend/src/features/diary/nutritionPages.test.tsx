// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'

import type { SavedMeal } from './api'
import type { PlanSlot } from './weeklyPlan'
import type { MealSetting } from './types'

const server = vi.hoisted(() => ({ meals: [] as (SavedMeal & { deleted?: boolean })[], plan: [] as PlanSlot[], foods: [] as unknown[], entries: [] as unknown[], coach: '' as unknown, seen: [] as string[], profileMeals: null as MealSetting[] | null }))
const drafts = vi.hoisted(() => vi.fn())
const deleteMeal = vi.hoisted(() => vi.fn())
vi.mock('../../lib/api', () => ({
  api: {
    get: vi.fn(async (url: string) => {
      const meals = server.meals.filter((m) => !m.deleted)
      if (url.endsWith('/saved-meals/')) return { data: meals }
      if (url.endsWith('/meal-plan/')) return { data: server.plan.filter((s) => meals.some((m) => m.id === s.saved_meal_id)) }
      if (url.endsWith('/coach/nutrition-plan/')) return { data: server.coach }
      if (url.endsWith('/foods/')) return { data: server.foods }
      return { data: '' } // no coach
    }),
    put: vi.fn(async (url: string, body: { saved_meal_id: string; id: string; name: string; items: { food_id: string; grams: string }[] }) => {
      if (url.includes('/saved-meals/')) {
        const updated = { ...server.meals.find((m) => m.id === body.id)!, name: body.name, items: body.items.map((i) => ({ ...empty, food: server.foods.find((f) => (f as { id: string }).id === i.food_id), grams: i.grams })) } as SavedMeal
        server.meals = server.meals.map((m) => m.id === updated.id ? updated : m)
        return { data: updated }
      }
      const [weekday, meal] = url.split('/days/')[1].split('/')
      server.plan = [...server.plan.filter((s) => !(s.weekday === Number(weekday) && s.meal === meal)), { weekday: Number(weekday), meal, saved_meal_id: body.saved_meal_id } as PlanSlot]
    }),
    post: vi.fn(async (url: string, body: { id: string; name: string; items: { food_id: string; grams: string }[]; revision: string }) => {
      if (url.endsWith('/seen/')) { server.seen.push(body.revision); (server.coach as { plan: { new: boolean } }).plan.new = false; return { data: '' } }
      if (url.endsWith('/restore/')) { server.meals.find((m) => url.includes(m.id))!.deleted = false; return { data: {} } }
      const meal = { id: body.id, name: body.name, items: body.items.map((i) => ({ ...empty, food: server.foods.find((f) => (f as { id: string }).id === i.food_id), grams: i.grams })) } as SavedMeal
      server.meals.push(meal)
      return { data: meal }
    }),
    delete: vi.fn(async (url: string) => {
      if (url.includes('/saved-meals/')) { server.meals.find((m) => url.includes(m.id))!.deleted = true; return }
      const [weekday, meal] = url.split('/days/')[1].split('/')
      server.plan = server.plan.filter((s) => !(s.weekday === Number(weekday) && s.meal === meal))
    }),
  },
  errorMessage: () => 'greška',
}))
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ me: { id: 'u1', profile: { is_coach: false, meals: server.profileMeals } } }) }))
vi.mock('./store', () => ({
  useDiaryDay: () => ({ offline: false, day: { status: null, entries: server.entries, target: { kcal: 2000 }, pendingIds: new Set(), errors: new Map() } }),
  saveDrafts: drafts, deleteMealEntries: deleteMeal, rememberFood: vi.fn(), loadDayEntries: vi.fn(), setDayStatus: vi.fn(), discardRejectedDayOps: vi.fn(), useRecentFoods: () => [],
}))

import { weekTableScreen, withWideWeekTable } from './wideWeekTable.testUtil'
import i18n from '../../i18n'
import { CoachPlanNotice } from './CoachPlanNotice'
import { DiaryPage } from './DiaryPage'
import { GroceryPage } from './GroceryPage'
import { MealPage } from './MealPage'
import { MyMealsPage } from './MyMealsPage'
import { SavedMealPage } from './SavedMealPage'
import { WeekPlanPage } from './WeekPlanPage'

const empty = { portion_name: '', name: '', kcal: null, protein_g: null, carbs_g: null, fat_g: null, fiber_g: null }
const food = (id: string, name: string, kcal: string, category: string) => ({ id, name, kcal, category, protein_g: '10', carbs_g: '10', fat_g: '1', fiber_g: null, portions: [], state: 'raw', source: 'expert' })
const oats = food('oats', 'Ovas', '380', 'grains')
const milk = food('milk', 'Mleko', '50', 'dairy')
const meal = (id: string, name: string, items: [unknown, string][]) => ({ id, name, items: items.map(([f, grams]) => ({ ...empty, food: f, grams })) }) as SavedMeal

let host: HTMLDivElement
let root: Root
const Where = () => { const { pathname, search } = useLocation(); return <i id="where">{pathname + search}</i> }
const where = () => host.querySelector('#where')!.textContent!
const settle = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise((r) => setTimeout(r, 2)) }) }
const find = (text: string) => [...document.querySelectorAll<HTMLElement>('button, a')].find((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').trim().startsWith(text))
const tap = async (text: string) => {
  const element = find(text)
  if (!element) throw new Error(`no "${text}" in: ${document.body.textContent}`)
  await act(async () => { element.click() })
  await settle()
}
/** In the open sheet, not behind it. */
const pick = async (text: string) => {
  const button = [...document.querySelectorAll<HTMLElement>('[role=dialog] button')].find((b) => b.textContent?.startsWith(text))!
  await act(async () => { button.click() })
  await settle()
}
const type = (selector: string, value: string) => act(async () => {
  const input = document.querySelector<HTMLInputElement>(selector)!
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
})
const open = async (url: string) => {
  root = createRoot(host)
  await act(async () => root.render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[url]}>
        <Where />
        <Routes>
          <Route path="/" element={<CoachPlanNotice />} />
          <Route path="/ishrana" element={<DiaryPage />} />
          <Route path="/ishrana/obrok" element={<MealPage />} />
          <Route path="/ishrana/plan" element={<WeekPlanPage />} />
          <Route path="/ishrana/obroci" element={<MyMealsPage />} />
          <Route path="/ishrana/obroci/novi" element={<SavedMealPage />} />
          <Route path="/ishrana/obroci/:id" element={<SavedMealPage />} />
          <Route path="/ishrana/kupovina" element={<GroceryPage />} />
          <Route path="*" element={null} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  ))
  await settle()
}

beforeAll(async () => { await i18n.changeLanguage('sr') })
withWideWeekTable()

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  localStorage.clear()
  drafts.mockReset()
  deleteMeal.mockReset().mockImplementation(async (_ownerId, _date, _meal, ids: string[]) => {
    server.entries = server.entries.filter((e) => !ids.includes((e as { id: string }).id))
    return ids.length
  })
  Object.assign(server, { meals: [meal('a', 'Ovsena kaša', [[oats, '60.0'], [milk, '200.0']])], plan: [], foods: [oats, milk], entries: [], coach: '', seen: [], profileMeals: null })
  host = document.createElement('div')
  document.body.appendChild(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

it('the main screen has the day with every meal one tap from adding, then three fields and nothing else', async () => {
  await open('/ishrana')
  const order = ['Ukupno za dan', 'Nedeljni plan ishrane', 'Moji obroci', 'Lista za kupovinu'].map((text) => host.textContent!.indexOf(text))
  expect(order).toEqual([...order].sort((a, b) => a - b))
  expect(order[0]).toBeGreaterThan(-1)
  expect(host.textContent).not.toMatch(/Baza namirnica|Status dana|Predlozi/)
  for (const n of [1, 2, 3, 4]) expect(find(`Dodaj: Obrok ${n}`)).toBeTruthy()
  expect(find('Dodaj: Obrok 5')).toBeUndefined()
  expect(find('Dodaj: Obrok 6')).toBeUndefined()
  expect(find('Podesi obroke')?.getAttribute('href')).toBe('/profil/obroci')
  await tap('Dodaj: Obrok 2')
  expect(where()).toMatch(/^\/ishrana\/dodaj\?datum=\d{4}-\d\d-\d\d&obrok=lunch$/)
})

const bodyRows = () => host.querySelectorAll('tbody tr')
const total = (weekday: number) => host.querySelectorAll('tfoot td')[weekday].textContent

it('the plan is a table of seven days with three meals and totals; a row can be added and removed', async () => {
  await open('/ishrana/plan')
  expect([...host.querySelectorAll('th')].map((th) => th.textContent)).toEqual(['Ponedeljak', 'Utorak', 'Sreda', 'Četvrtak', 'Petak', 'Subota', 'Nedelja'])
  expect(bodyRows()).toHaveLength(3)
  expect(find('Ukloni poslednji red')).toBeUndefined() // never fewer than three
  await tap('Dodaj obrok: Ponedeljak · Obrok 1')
  await pick('Ovsena kaša')
  expect(server.plan).toEqual([{ weekday: 0, meal: 'breakfast', saved_meal_id: 'a' }])
  expect(bodyRows()[0].textContent).toContain('Ovas 60\u00a0g')
  expect(total(0)).toBe('Ukupno:328 kcalP = 26 gUH = 26 gM = 2,6 g') // 60 g × 3,8 + 200 g × 0,5
  expect(total(1)).toContain('0 kcal')

  await tap('+ Proširi plan')
  expect(bodyRows()).toHaveLength(4)
  expect(bodyRows()[3].querySelectorAll('button')).toHaveLength(7)
  await tap('Dodaj obrok: Nedelja · Obrok 4')
  await pick('Ovsena kaša')
  expect(total(6)).toContain('328 kcal')
  act(() => root.unmount())

  await open('/ishrana/plan')
  expect(bodyRows()).toHaveLength(4)
  window.confirm = vi.fn(() => true)
  await tap('Ukloni poslednji red')
  expect(window.confirm).toHaveBeenCalled()
  expect([bodyRows().length, server.plan.length]).toEqual([3, 1])
})

it('a planned meal can be taken out of its day and put back', async () => {
  server.plan = [{ weekday: 0, meal: 'breakfast', saved_meal_id: 'a' }]
  await open('/ishrana/plan')
  await tap('Ovsena kaša: Ponedeljak')
  await tap('Ukloni iz ovog dana')
  expect(server.plan).toHaveLength(0)
  await tap('Vrati')
  expect(server.plan).toHaveLength(1)
})

it('a meal made for a place in the plan comes back into that place', async () => {
  await open('/ishrana/plan')
  await tap('Dodaj obrok: Sreda · Obrok 2')
  await tap('+ Novi obrok')
  expect(where()).toBe('/ishrana/obroci/novi')
  await tap('Ovas')
  await type('input[inputmode="decimal"]', '100')
  await tap('+ Dodaj namirnicu')
  await tap('Mleko')
  expect(host.textContent).toContain('430 kcal') // as it is put together
  await tap('Sačuvaj') // without a name
  expect(where()).toBe('/ishrana/plan?dan=2')
  expect(server.meals[1].name).toBe('Obrok 2')
  expect(server.plan).toEqual([{ weekday: 2, meal: 'lunch', saved_meal_id: server.meals[1].id }])
})

it('on a phone a meal made for another day comes back on that day, in sight', async () => {
  weekTableScreen.wide = false
  const names = ['Ponedeljak', 'Utorak', 'Sreda', 'Četvrtak', 'Petak', 'Subota', 'Nedelja']
  const today = (new Date().getDay() + 6) % 7
  const other = (today + 3) % 7
  const dayTab = (weekday: number) => document.querySelector<HTMLButtonElement>(`[role=tab][aria-label="${names[weekday]}"]`)!
  await open('/ishrana/plan')
  expect(host.querySelector('table')).toBeNull()
  expect(dayTab(today).getAttribute('aria-selected')).toBe('true')
  await act(async () => dayTab(other).click())
  await settle()
  expect(where()).toBe(`/ishrana/plan?dan=${other}`)
  await tap(`Dodaj obrok: ${names[other]} · Obrok 2`)
  await tap('+ Novi obrok')
  expect(where()).toBe('/ishrana/obroci/novi')
  await tap('Ovas')
  await type('input[inputmode="decimal"]', '100')
  await tap('Sačuvaj')
  // Back on the same day, with the new meal in its field, not on today.
  expect(where()).toBe(`/ishrana/plan?dan=${other}`)
  expect(server.plan).toEqual([{ weekday: other, meal: 'lunch', saved_meal_id: server.meals[1].id }])
  expect(dayTab(other).getAttribute('aria-selected')).toBe('true')
  expect(find(`Obrok 2: ${names[other]} · Obrok 2`)).toBeTruthy()
})

it('on a phone editing a planned meal keeps its selected weekday on return', async () => {
  weekTableScreen.wide = false
  const names = ['Ponedeljak', 'Utorak', 'Sreda', 'Četvrtak', 'Petak', 'Subota', 'Nedelja']
  const today = (new Date().getDay() + 6) % 7
  const other = (today + 3) % 7
  server.plan = [{ weekday: other as PlanSlot['weekday'], meal: 'breakfast', saved_meal_id: 'a' }]
  await open(`/ishrana/plan?dan=${other}`)
  await tap(`Ovsena kaša: ${names[other]}`)
  await tap('Izmeni obrok')
  expect(where()).toBe('/ishrana/obroci/a')
  await type('input[name="name"]', 'Nova kaša')
  await tap('Sačuvaj')
  expect(where()).toBe(`/ishrana/plan?dan=${other}`)
  expect(find(`Nova kaša: ${names[other]} · Obrok 1`)).toBeTruthy()
  expect(document.querySelector(`[role=tab][aria-label="${names[other]}"]`)?.getAttribute('aria-selected')).toBe('true')
  expect(server.plan).toEqual([{ weekday: other, meal: 'breakfast', saved_meal_id: 'a' }])
})

it('writes a planned meal in the diary with one tap', async () => {
  server.plan = [{ weekday: 1, meal: 'breakfast', saved_meal_id: 'a' }]
  await open('/ishrana/obrok?datum=2026-12-15&obrok=breakfast') // a Tuesday
  expect(host.textContent).toContain('Po tvom planu')
  await tap('Upiši iz plana')
  const written = drafts.mock.calls[0][1] as { preview: { date: string; meal: string; name: string; kcal: string } }[]
  expect(written.map((d) => [d.preview.date, d.preview.meal, d.preview.name, d.preview.kcal])).toEqual([
    ['2026-12-15', 'breakfast', 'Ovas', '228.0'], ['2026-12-15', 'breakfast', 'Mleko', '100.0'],
  ])
})

it('fifth and sixth planned meals are in the diary of their day, also when the profile has four meals', async () => {
  server.plan = [
    { weekday: 1, meal: 'meal5', saved_meal_id: 'a' },
    { weekday: 1, meal: 'meal6', saved_meal_id: 'a' },
  ]
  await open('/ishrana?datum=2026-12-14') // a Monday
  expect(find('Dodaj: Obrok 5')).toBeUndefined()
  expect(find('Dodaj: Obrok 6')).toBeUndefined()
  act(() => root.unmount())
  await open('/ishrana?datum=2026-12-15')
  expect(find('Dodaj: Obrok 5')).toBeTruthy()
  expect(find('Dodaj: Obrok 6')?.getAttribute('href')).toBe('/ishrana/dodaj?datum=2026-12-15&obrok=meal6')
  await tap('Obrok 5')
  expect(where()).toBe('/ishrana/obrok?datum=2026-12-15&obrok=meal5')
  expect(find('Obrok 5')).toBeTruthy()
  await tap('Upiši iz plana')
  expect(drafts).toHaveBeenCalledOnce()
})

it('diary follows enabled profile meals and preserves custom names', async () => {
  server.profileMeals = [
    { key: 'breakfast', enabled: true, name: 'Pre treninga' },
    { key: 'lunch', enabled: false, name: '' },
    { key: 'dinner', enabled: true, name: '' },
    { key: 'snack', enabled: false, name: '' },
    { key: 'meal5', enabled: true, name: 'Posle treninga' },
    { key: 'meal6', enabled: true, name: '' },
  ]
  await open('/ishrana')
  for (const label of ['Pre treninga', 'Obrok 3', 'Posle treninga', 'Obrok 6']) expect(find(`Dodaj: ${label}`)).toBeTruthy()
  expect(find('Dodaj: Obrok 2')).toBeUndefined()
  expect(find('Dodaj: Obrok 4')).toBeUndefined()
  await tap('Dodaj: Posle treninga')
  expect(where()).toMatch(/&obrok=meal5$/)
})

it('opens every screen without a coach, whichever was first to ask about his plan', async () => {
  server.plan = [{ weekday: 1, meal: 'breakfast', saved_meal_id: 'a' }]
  server.entries = [oats, milk].map((f, i) => ({ id: String(i), date: '2026-12-15', meal: 'breakfast', food_id: f.id, name: f.name, kcal: '100.0', protein_g: null, carbs_g: null, fat_g: null, grams: '50.0' }))
  await open('/ishrana/obrok?datum=2026-12-15&obrok=breakfast')
  expect(host.textContent).toContain('Upisano po planu: Ovsena kaša')
  expect(find('Upiši iz plana')).toBeUndefined() // not twice
  await tap('Nazad')
  await tap('Lista za kupovinu')
  expect(host.textContent).toContain('Ovas60 g')
})

it('my meals: Obrok 1 waits to be filled in, then another can be added; deleting can be undone', async () => {
  server.meals = []
  await open('/ishrana/obroci')
  await tap('Obrok 1')
  await tap('Ovas')
  await tap('Sačuvaj')
  expect(server.meals[0].name).toBe('Obrok 1')
  expect(host.textContent).toContain('380 kcal')
  await tap('+ Dodaj obrok')
  expect(host.querySelector('h1')!.textContent).toBe('Obrok 2')
  await tap('Mleko')
  await type('[name="name"]', 'Užina')
  await tap('Sačuvaj')
  expect(server.meals.map((m) => m.name)).toEqual(['Obrok 1', 'Užina'])

  await tap('Opcije: Užina')
  await tap('Obriši obrok')
  expect(find('Užina')).toBeUndefined()
  await tap('Vrati')
  expect(find('Užina')).toBeTruthy()
})

it('the shopping list adds up the week, keeps ticks, and asks again when more is needed', async () => {
  server.plan = [0, 3, 6].map((weekday) => ({ weekday, meal: 'breakfast', saved_meal_id: 'a' }) as PlanSlot)
  await open('/ishrana/kupovina')
  expect(host.textContent).toContain('Ovas180 g')
  expect(host.textContent).toContain('Mleko600 g')
  const box = (name: string) => [...host.querySelectorAll('label')].find((l) => l.textContent?.startsWith(name))!.querySelector('input')!
  await act(async () => { box('Ovas').click() })
  expect(host.textContent).toContain('Kupljeno 1 od 2')
  act(() => root.unmount())

  await open('/ishrana/kupovina')
  expect(box('Ovas').checked).toBe(true)
  act(() => root.unmount())

  server.plan.push({ weekday: 5, meal: 'dinner', saved_meal_id: 'a' })
  await open('/ishrana/kupovina')
  expect([box('Ovas').checked, host.textContent!.includes('Ovas240 g')]).toEqual([false, true])
})

const coachPlan = (fields = {}) => ({
  connected: true, allowed: true, coach_name: 'Ana', ...fields,
  plan: { revision: 'r1', updated_at: null, new: true, items: [0, 3].map((weekday) => ({ ...empty, weekday, meal: 'lunch', meal_name: 'Trenerova kaša', food_id: 'oats', food: oats, grams: '100.0', alternatives: [] })), ...fields },
})

it("the coach's plan is announced, then shown in place of one's own, only to look at", async () => {
  server.plan = [{ weekday: 0, meal: 'breakfast', saved_meal_id: 'a' }]
  server.coach = coachPlan()
  await open('/')
  expect(host.textContent).toContain('Trener je dodao plan ishrane!')
  await tap('Otvori')
  expect(server.seen).toEqual(['r1'])
  expect(bodyRows()).toHaveLength(3)
  expect(bodyRows()[1].textContent).toContain('Trenerova kašaOvas 100\u00a0g')
  expect(total(3)).toContain('380 kcal')
  expect(host.textContent).not.toContain('Ovsena kaša')
  expect(host.querySelectorAll('table button')).toHaveLength(0)
  expect(find('+ Proširi plan')).toBeUndefined()
  act(() => root.unmount())

  await open('/ishrana/kupovina')
  expect(host.textContent).toContain('Ovas200 g')
  expect(host.textContent).not.toContain('Mleko')
})

it('the message about it can be closed', async () => {
  server.coach = coachPlan()
  await open('/')
  await tap('Zatvori')
  expect(server.seen).toEqual(['r1'])
  expect(host.textContent).not.toContain('Trener je dodao')
})

it('with a coach who is only for training the plan stays one\'s own', async () => {
  server.plan = [{ weekday: 0, meal: 'breakfast', saved_meal_id: 'a' }]
  server.coach = { ...coachPlan(), plan: null, allowed: false }
  await open('/ishrana/plan')
  expect(host.textContent).not.toContain('Plan ishrane određuje tvoj trener')
  expect(find('Dozvoli treneru')).toBeTruthy()
  expect(host.querySelectorAll('table button').length).toBeGreaterThan(0)
  expect(find('+ Proširi plan')).toBeTruthy()
})

it("with a coach who guides nutrition but has not sent a plan one's own cannot be changed", async () => {
  server.plan = [{ weekday: 0, meal: 'breakfast', saved_meal_id: 'a' }]
  server.coach = { ...coachPlan(), plan: null, allowed: true }
  await open('/ishrana/plan')
  expect(host.textContent).toContain('Plan ishrane određuje tvoj trener Ana.')
  expect(host.textContent).toContain('Ovsena kaša')
  expect([host.querySelectorAll('table button').length, find('+ Proširi plan')]).toEqual([0, undefined])
})

it('holds a logged meal to confirm removal; cancel preserves it, confirming updates only its entries', async () => {
  const date = '2026-12-15'
  server.entries = [
    { id: 'a', date, meal: 'breakfast', name: 'Ovas', kcal: '100', protein_g: '10', carbs_g: '10', fat_g: '1' },
    { id: 'b', date, meal: 'breakfast', name: 'Mleko', kcal: '50', protein_g: '5', carbs_g: '5', fat_g: '1' },
    { id: 'c', date, meal: 'lunch', name: 'Ručak', kcal: '200', protein_g: '20', carbs_g: '20', fat_g: '2' },
  ]
  server.plan = [{ weekday: 1, meal: 'breakfast', saved_meal_id: 'a' }]
  await open('/ishrana?datum=' + date)
  const tile = find('Obrok 1:')!
  await act(async () => {
    tile.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', clientX: 10, clientY: 10 }))
    await new Promise((r) => setTimeout(r, 550))
  })
  await act(async () => {
    tile.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' }))
    tile.click()
  })
  expect(where()).toBe('/ishrana?datum=' + date)
  expect(document.querySelector('[role=dialog]')?.textContent).toContain('Broj stavki: 2 (150 kcal)')
  expect(deleteMeal).not.toHaveBeenCalled()
  await tap('Zatvori')
  expect(deleteMeal).not.toHaveBeenCalled()
  expect(find('Opcije: Obrok 3')).toBeUndefined() // empty meals have no destructive option
  await tap('Opcije: Obrok 1')
  await pick('Ukloni ceo obrok')
  expect(deleteMeal).toHaveBeenCalledExactlyOnceWith('u1', date, 'breakfast', ['a', 'b'])
  expect(find('Obrok 1: 0 kcal')).toBeTruthy()
  expect(find('Obrok 2: 200 kcal')).toBeTruthy()
  expect(host.querySelector('.dashboard-metric')?.textContent).toContain('200')
  expect(server.meals).toHaveLength(1)
  expect(server.plan).toHaveLength(1)
})

it('also offers removal in the meal detail and keeps the meal on failure', async () => {
  const date = '2026-12-15'
  server.entries = [{ id: 'a', date, meal: 'meal5', name: 'Ovas', kcal: '100', protein_g: null, carbs_g: null, fat_g: null }]
  deleteMeal.mockRejectedValueOnce(new Error('disk full'))
  await open('/ishrana/obrok?datum=' + date + '&obrok=meal5')
  await tap('Opcije: Obrok 5')
  await pick('Ukloni ceo obrok')
  expect(document.querySelector('[role=dialog]')?.textContent).toContain('greška')
  expect(server.entries).toHaveLength(1)
})
