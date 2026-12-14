// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'

import type { Change, StudioExercise, StudioFood } from './api'

const server = vi.hoisted(() => ({
  food: {} as StudioFood, exercise: {} as StudioExercise, changes: [] as Change[], conflict: false,
  calls: [] as { method: string; url: string; body?: Record<string, unknown> }[],
}))
vi.mock('../../lib/api', async () => {
  const { AxiosError } = await import('axios')
  const write = (method: string) => vi.fn(async (url: string, body: Record<string, unknown>) => {
    server.calls.push({ method, url, body })
    if (server.conflict) {
      throw new AxiosError('conflict', undefined, undefined, undefined, { status: 409, data: {} } as never)
    }
    const status = url.endsWith('/archive/') ? 'archived' : body?.publish || url.endsWith('/restore/') ? 'published' : server.food.status
    const { publish: _publish, ...values } = body ?? {}
    server.food = { ...server.food, ...values, status, revision: `r${server.calls.length}` } as StudioFood
    return { data: server.food }
  })
  return {
    api: {
      get: vi.fn(async (url: string) => {
        if (url.includes('/changes/')) return { data: { results: server.changes, more: false } }
        if (url === '/studio/foods/') return { data: { results: [server.food], more: false } }
        return { data: url.includes('/exercises/') ? server.exercise : server.food }
      }),
      patch: write('patch'),
      post: write('post'),
    },
    errorMessage: () => 'Neko drugi je izmenio.',
  }
})

import i18n from '../../i18n'
import { StudioExercisePage } from './StudioExercisePage'
import { StudioFoodPage } from './StudioFoodPage'
import { StudioListPage } from './StudioListPage'

let host: HTMLDivElement
let root: Root
const Where = () => { const { pathname, search } = useLocation(); return <i id="where">{pathname + search}</i> }
const wait = (ms = 20) => act(async () => { await new Promise((r) => setTimeout(r, ms)) })
const button = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === text)
const click = async (text: string) => { await act(async () => button(text)!.click()); await wait() }
const type = (name: string, value: string) => act(async () => {
  const input = host.querySelector<HTMLInputElement>(`[name="${name}"]`)!
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
})
const open = async (path: string) => {
  await act(async () => root.render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Where />
        <Routes>
          <Route path="/studio/namirnice" element={<StudioListPage kind="food" />} />
          <Route path="/studio/namirnice/:id" element={<StudioFoodPage />} />
          <Route path="/studio/vezbe/:id" element={<StudioExercisePage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  ))
  await wait()
}

beforeAll(async () => { await i18n.changeLanguage('sr') })
beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  server.calls = []
  server.changes = []
  server.conflict = false
  server.food = {
    id: 'f1', status: 'published', revision: 'r0', source: 'expert', source_ref: 'kal:1', verified: true, name: 'Pirinač', name_en: 'Rice',
    aliases: '', category: 'grains', state: 'raw', kcal: '350.0', protein_g: '7.00', carbs_g: '78.00', fat_g: '1.00', fiber_g: null,
    barcode: '', portions: [{ name: 'šolja', name_en: 'cup', grams: '180.00' }],
  }
  server.exercise = {
    id: 'e1', status: 'published', revision: 'r0', slug: 'bench-press', name: 'Potisak', name_en: 'Bench press', aliases: '', muscle: 'chest',
    equipment: 'barbell', measurement: 'weight_reps', load_mode: 'total', unilateral: false,
    categories: [{ muscle: 'chest', focus: 'middle_chest', joint: 'compound' }], instructions: '', instructions_en: '',
    recording_locked: true, used_in: ['Celo telo'],
  }
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

it('saves an edit of a published food with its revision', async () => {
  await open('/studio/namirnice/f1')
  expect(button('Sačuvaj za sve')!.disabled).toBe(true)
  await type('kcal', '352,5')
  await click('Sačuvaj za sve')
  expect(server.calls).toHaveLength(1)
  expect(server.calls[0]).toMatchObject({
    method: 'patch', url: '/studio/foods/f1/',
    body: { revision: 'r0', publish: false, kcal: '352.5', fiber_g: null, portions: [{ name: 'šolja', name_en: 'cup', grams: '180' }] },
  })
  expect(host.textContent).toContain('Sačuvano. Izmena važi za sve korisnike.')
  await type('name', 'Riža')
  await click('Sačuvaj za sve')
  expect(server.calls[1].body!.revision).toBe('r1')
})

it('explains a wrong number instead of saving, and only warns about calories', async () => {
  await open('/studio/namirnice/f1')
  await type('protein_g', '7,5,5')
  await click('Sačuvaj za sve')
  expect(server.calls).toHaveLength(0)
  expect(host.querySelector('[role="alert"]')!.textContent).toContain('7,5,5')
  await type('protein_g', '7')
  await type('kcal', '100')
  expect(host.textContent).toContain('iz makroa izlazi oko 349 kcal')
  await click('Sačuvaj za sve')
  expect(server.calls).toHaveLength(1)
})

it('a new food keeps one ID over repeated attempts and opens as a saved item', async () => {
  server.food = { ...server.food, status: 'draft' }
  await open('/studio/namirnice/nova')
  await type('name', 'Keks')
  await type('kcal', '400')
  server.conflict = true
  await click('Objavi svima')
  server.conflict = false
  await click('Objavi svima')
  const [first, second] = server.calls
  expect(first.body!.id).toBe(second.body!.id)
  expect(second).toMatchObject({ method: 'post', url: '/studio/foods/', body: { publish: true, name: 'Keks' } })
  expect(host.querySelector('#where')!.textContent).toBe(`/studio/namirnice/${second.body!.id}`)
  expect(host.textContent).toContain('Objavljeno svim korisnicima.')
})

it('hides with undo', async () => {
  await open('/studio/namirnice/f1')
  await click('Sakrij od korisnika')
  expect(button('Vrati u upotrebu')).toBeTruthy()
  await click('Vrati')
  expect(server.calls.map((c) => c.url)).toEqual(['/studio/foods/f1/archive/', '/studio/foods/f1/restore/'])
  expect(button('Sakrij od korisnika')).toBeTruthy()
})

it('offers to load the item again when somebody else saved it first', async () => {
  await open('/studio/namirnice/f1')
  await type('name', 'Riža')
  server.conflict = true
  await click('Sačuvaj za sve')
  expect(host.querySelector<HTMLInputElement>('[name="name"]')!.value).toBe('Riža')
  server.conflict = false
  server.food = { ...server.food, name: 'Basmati', revision: 'r9' }
  await click('Učitaj ponovo (nesačuvano se gubi)')
  expect(host.querySelector<HTMLInputElement>('[name="name"]')!.value).toBe('Basmati')
})

it('shows what changed and puts the earlier values back', async () => {
  server.changes = [{
    id: 'c1', kind: 'food', object_id: 'f1', name: 'Pirinač', action: 'update', editor: 'Kal', created_at: '2026-12-14T12:00:00Z',
    changes: [{ field: 'kcal', before: '340.5', after: '350.0' }, { field: 'fiber_g', before: null, after: '1.00' }],
  }]
  await open('/studio/namirnice/f1')
  expect(host.textContent).toContain('340,5')
  expect(host.textContent).toContain('nepoznato')
  window.confirm = () => true
  await click('Vrati na stanje pre ove izmene')
  expect(server.calls[0]).toMatchObject({ url: '/studio/foods/f1/revert/', body: { change_id: 'c1', revision: 'r0' } })
})

it('keeps how a used exercise is measured, and says why it cannot be hidden', async () => {
  await open('/studio/vezbe/e1')
  expect(host.querySelector('fieldset[disabled] [name="measurement"]')).toBeTruthy()
  expect(button('Sakrij od korisnika')).toBeUndefined()
  expect(host.textContent).toContain('deo predloženih treninga: Celo telo')
  await click('+ Dodaj kategoriju')
  await click('Sačuvaj za sve')
  expect(server.calls[0].body!.categories).toEqual([
    { muscle: 'chest', focus: 'middle_chest', joint: 'compound' }, { muscle: 'chest', focus: 'upper_chest', joint: 'compound' },
  ])
})

it('keeps the search in the address, so going back from an item finds it again', async () => {
  await open('/studio/namirnice?status=archived')
  expect(host.querySelector<HTMLSelectElement>('[name="status"]')!.value).toBe('archived')
  const search = host.querySelector<HTMLInputElement>('input[type="search"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'pir')
    search.dispatchEvent(new Event('input', { bubbles: true }))
  })
  expect(host.querySelector('#where')!.textContent).toBe('/studio/namirnice?status=archived&q=pir')
  expect(host.textContent).toContain('Pirinač')
})
