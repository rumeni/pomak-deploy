// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'

import type { WeeklyItem } from './weeklyNutrition'

type Sent = { items: (Partial<WeeklyItem> & { food_id?: string })[]; expected_revision: string | null; request_id: string }
const server = vi.hoisted(() => ({ foods: [] as { id: string }[], meals: [] as { id: string; name: string; items: unknown[] }[], items: [] as unknown[], revision: null as string | null, allowed: true, sent: [] as unknown[], lose: false }))
const empty = { portion_name: '', name: '', kcal: null, protein_g: null, carbs_g: null, fat_g: null, fiber_g: null }
vi.mock('../../lib/api', () => {
  const plan = () => ({ data: { allowed: server.allowed, assigned: !!server.items.length, updated_at: null, revision: server.revision, items: server.items, access: { connection_id: 'c1' } } })
  const food = (id?: string) => server.foods.find((f) => f.id === id) ?? null
  return {
    api: {
      get: vi.fn(async (url: string) => {
        if (url.endsWith('/nutrition-plan/')) return plan()
        if (url.endsWith('/saved-meals/')) return { data: server.meals }
        if (url.endsWith('/foods/')) return { data: server.foods }
        return { data: [] }
      }),
      put: vi.fn(async (_url: string, body: Sent) => {
        if (body.expected_revision !== server.revision) throw new Error('conflict')
        server.sent.push(body)
        server.revision = body.request_id
        server.items = body.items.map((i) => ({ ...empty, alternatives: [], ...i, grams: Number(i.grams).toFixed(1), food: food(i.food_id) }))
        if (server.lose) { server.lose = false; throw new Error('lost') }
        return plan()
      }),
      post: vi.fn(async (_url: string, body: { id: string; name: string; items: { food_id: string; grams: string }[] }) => {
        const meal = { ...body, items: body.items.map((i) => ({ ...empty, ...i, food: food(i.food_id) })) }
        server.meals.push(meal)
        return { data: meal }
      }),
    },
    errorMessage: (e: Error) => `greška: ${e.message}`,
  }
})
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ me: { id: 'coach', profile: { is_coach: true } } }) }))
vi.mock('./guard', () => ({ useClientGuard: () => ({ state: 'ok' }) }))
vi.mock('./api', () => ({ useCoachClient: () => ({ data: { connection: { client: { name: 'Marko' } } } }) }))

import { withWideWeekTable } from '../diary/wideWeekTable.testUtil'
import i18n from '../../i18n'
import { ClientNutritionPlanPage } from './ClientNutritionPlanPage'

const food = (id: string, name: string, kcal: string) => ({ id, name, kcal, category: 'grains', protein_g: '10', carbs_g: '10', fat_g: '1', fiber_g: null, portions: [], state: 'raw', source: 'expert', is_custom: false })
const oats = food('oats', 'Ovas', '380')
const milk = food('milk', 'Mleko', '50')

let host: HTMLDivElement
let root: Root
let qc: QueryClient
const settle = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise((r) => setTimeout(r, 2)) }) }
const buttons = () => [...(document.querySelector('[role=dialog]') ?? document.body).querySelectorAll<HTMLButtonElement>('button')]
const find = (text: string) => buttons().find((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').trim().startsWith(text))
const tap = async (text: string) => {
  const element = find(text)
  if (!element) throw new Error(`no "${text}" in: ${document.body.textContent}`)
  await act(async () => { element.click() })
  await settle()
}
const type = (selector: string, value: string) => act(async () => {
  const input = document.querySelector<HTMLInputElement>(selector)!
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
})
const open = async () => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  root = createRoot(host)
  await act(async () => root.render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/trener/klijenti/m/ishrana']}><Routes><Route path="/trener/klijenti/:id/ishrana" element={<ClientNutritionPlanPage />} /></Routes></MemoryRouter>
    </QueryClientProvider>,
  ))
  await settle()
}
const sent = () => server.sent as Sent[]

beforeAll(async () => { await i18n.changeLanguage('sr') })
withWideWeekTable()

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  Object.assign(server, { foods: [oats, milk], meals: [{ id: 'a', name: 'Kaša', items: [{ ...empty, food: oats, grams: '60.0' }] }], items: [], revision: null, allowed: true, sent: [], lose: false })
  host = document.createElement('div')
  document.body.appendChild(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

it('the coach fills the table, corrects a meal, sends it, and a changed plan replaces it', async () => {
  await open()
  expect(host.textContent).toContain('Marko')
  expect(find('Pošalji klijentu')!.disabled).toBe(true)
  await tap('Dodaj obrok: Ponedeljak · Obrok 1')
  await tap('Kaša')
  expect(host.querySelector('tfoot td')!.textContent).toContain('228 kcal')
  // A wrong amount is corrected for this plan only.
  await tap('Kaša: Ponedeljak')
  await tap('Izmeni obrok')
  await type('[role=dialog] input[inputmode="decimal"]', '100')
  await tap('Stavi u plan')
  expect(server.meals[0].items).toMatchObject([{ grams: '60.0' }])
  // A new meal on the spot is also kept among the coach's own.
  await tap('Dodaj obrok: Utorak · Obrok 2')
  await tap('+ Novi obrok')
  await tap('Mleko')
  await tap('Stavi u plan')
  expect(server.meals.map((m) => m.name)).toEqual(['Kaša', 'Obrok 2'])
  await tap('Pošalji klijentu')
  expect(sent()[0].items).toEqual([
    { weekday: 0, meal: 'breakfast', meal_name: 'Kaša', portion_name: '', food_id: 'oats', grams: '100' },
    { weekday: 1, meal: 'lunch', meal_name: 'Obrok 2', portion_name: '', food_id: 'milk', grams: '100' },
  ])
  expect(document.body.textContent).toContain('Plan je poslat klijentu.')
  expect(find('Pošalji klijentu')!.disabled).toBe(true)

  await tap('Kaša: Ponedeljak')
  await tap('Ukloni iz ovog dana')
  await tap('Pošalji klijentu')
  expect([sent()[1].expected_revision, sent()[1].items.length]).toEqual([sent()[0].request_id, 1])
})

it('an answer that got lost does not stop the work, and a newer plan is never overwritten', async () => {
  await open()
  await tap('Dodaj obrok: Ponedeljak · Obrok 1')
  await tap('Kaša')
  server.lose = true
  await tap('Pošalji klijentu')
  await settle()
  expect(find('Pošalji klijentu')!.disabled).toBe(true) // it did arrive
  expect(document.body.textContent).not.toContain('greška')
  expect(document.body.textContent).toContain('Plan je poslat klijentu.')

  await tap('Dodaj obrok: Utorak · Obrok 1')
  await tap('Kaša')
  server.revision = 'other'
  await act(async () => { await qc.invalidateQueries() })
  await settle()
  expect(document.body.textContent).toContain('Klijentu je u međuvremenu poslat noviji plan')
  expect(find('Pošalji klijentu')!.disabled).toBe(true)
  expect(sent()).toHaveLength(1)
})

it('needs the consent of the client', async () => {
  server.allowed = false
  await open()
  expect(host.textContent).toContain('Klijent ti nije dozvolio')
  expect(host.querySelector('table')).toBeNull()
})
