// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'

type Write = { url: string; body: Record<string, never> }
const server = vi.hoisted(() => ({ exercises: [] as unknown[], foods: [] as unknown[], plan: [] as unknown[], program: null as unknown, coach: '' as unknown, writes: [] as Write[], fail: 0 }))
vi.mock('../../lib/api', () => {
  const write = async (url: string, body: never) => {
    if (server.fail-- === 1) throw new Error('mreža')
    server.writes.push({ url, body })
    return { data: {} }
  }
  return {
    api: {
      get: vi.fn(async (url: string) => {
        if (url === '/training/exercises/') return { data: server.exercises }
        if (url === '/nutrition/foods/') return { data: server.foods }
        if (url === '/nutrition/meal-plan/') return { data: server.plan }
        if (url === '/training/program/') return { data: { program: server.program } }
        if (url === '/training/schedule/') return { data: { days: [] } }
        if (url === '/coach/nutrition-plan/') return { data: server.coach }
        return { data: [] }
      }),
      post: vi.fn(write), put: vi.fn(write),
    },
    errorMessage: (e: Error) => `greška: ${e.message}`,
  }
})
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ me: { id: 'u1', profile: { is_coach: false, meals: null } } }) }))

const picture = vi.hoisted(() => ({ read: vi.fn() }))
vi.mock('./readPicture', () => ({ isPicture: async (f: File) => f.type.startsWith('image/'), readPicture: picture.read }))

import { withWideWeekTable } from '../diary/wideWeekTable.testUtil'
import i18n from '../../i18n'
import { ImportNutritionPage } from './ImportNutrition'
import { ImportTrainingPage } from './ImportTraining'

const exercise = (id: string, name: string, measurement = 'weight_reps', aliases = '') => ({ id, slug: id, name, aliases, measurement, equipment: 'barbell', load_mode: 'total', muscle: 'chest', instructions: '', is_custom: false })
const food = (id: string, name: string, kcal: string, aliases = '', portions: { name: string; grams: string }[] = []) => ({ id, name, aliases, kcal, protein_g: '10', carbs_g: '10', fat_g: '1', fiber_g: null, portions, state: 'raw', source: 'expert', is_custom: false })

let host: HTMLDivElement
let root: Root
const Where = () => <i id="where">{useLocation().pathname}</i>
const where = () => host.querySelector('#where')!.textContent
const settle = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise((r) => setTimeout(r, 2)) }) }
const find = (text: string) => [...(document.querySelector('[role=dialog]') ?? document.body).querySelectorAll<HTMLElement>('button, a')].find((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').trim().startsWith(text))
const tap = async (text: string) => {
  const element = find(text)
  if (!element) throw new Error(`no "${text}" in: ${document.body.textContent}`)
  await act(async () => { element.click() })
  await settle()
}
const type = async (selector: string, value: string) => {
  await act(async () => {
    const input = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const open = async (url: string) => {
  root = createRoot(host)
  await act(async () => root.render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[url]}>
        <Where />
        <Routes>
          <Route path="/trening/unos" element={<ImportTrainingPage />} />
          <Route path="/trener/programi/unos" element={<ImportTrainingPage coach />} />
          <Route path="/ishrana/unos" element={<ImportNutritionPage />} />
          <Route path="*" element={null} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  ))
  await settle()
}
const paste = async (text: string) => { await type('textarea', text); await tap('Prepoznaj') }

beforeAll(async () => { await i18n.changeLanguage('sr') })
withWideWeekTable()

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  localStorage.clear()
  window.scrollTo = vi.fn()
  Object.assign(server, {
    exercises: [exercise('bench-press', 'Potisak sa ravne klupe (šipka)'), exercise('deadlift', 'Mrtvo dizanje'), exercise('plank', 'Plank', 'duration'), exercise('lying-leg-raise', 'Podizanje nogu ležeći'), exercise('hanging-leg-raise', 'Podizanje nogu u visu')],
    foods: [food('egg', 'Jaje (sirovo)', '143', 'jaje', [{ name: '1 jaje', grams: '50.00' }]), food('y1', 'Grčki jogurt, bez masti', '59', 'grčki jogurt'), food('y2', 'Grčki jogurt, punomasni', '97', 'grčki jogurt'), food('tortilla', 'Tortilja pšenična', '300', 'tortilja')],
    plan: [], program: null, coach: '', writes: [], fail: 0,
  })
  host = document.createElement('div')
  document.body.appendChild(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const PROGRAM = 'Ponedeljak - Push\nBenč 4x6-10 80kg\nPodizanje nogu 3x12\nČetvrtak - Pull\nMrtvo dizanje 3x5\nPlank 3x30sek\nPodizanje nogu 3x15'

it('a trainer\'s program becomes workouts on their days; an unclear exercise is asked about once', async () => {
  await open('/trener/programi/unos')
  await paste(PROGRAM)
  expect(host.textContent).toContain('Sigurno 3 od 4')
  await tap('Promeni: Podizanje nogu')
  await tap('Podizanje nogu u visu')
  expect(host.textContent).toContain('Sigurno 4 od 4')
  // The answer to the first try is lost: the second one sends the same workout, not another one.
  server.fail = 2
  await tap('Sačuvaj 2 treninga')
  expect(host.textContent).toContain('greška: mreža')
  await tap('Sačuvaj 2 treninga')
  const routines = server.writes.filter((w) => w.url.startsWith('/training/routines/')).map((w) => w.body) as unknown as { id: string; name: string; exercises: { exercise_id: string; sets: Record<string, unknown>[] }[] }[]
  expect(new Set(routines.map((r) => r.id)).size).toBe(2)
  const [push, pull] = routines.slice(-2)
  expect([push.name, ...push.exercises.map((e) => [e.exercise_id, e.sets.length, e.sets[0].reps_min, e.sets[0].reps_max, e.sets[0].weight_kg])]).toEqual(['Ponedeljak - Push', ['bench-press', 4, 6, 10, '80.00'], ['hanging-leg-raise', 3, 12, 12, null]])
  expect(pull.exercises[1].sets[0]).toMatchObject({ reps_min: null, duration_seconds: 30 })
  const template = server.writes[server.writes.length - 1] as unknown as { url: string; body: { id: string; program_weeks: unknown } }
  expect(template.url).toBe('/coach/templates/?create_only=1')
  expect(template.body.program_weeks).toEqual([{ days: [{ weekday: 0, routine_id: push.id }, { weekday: 3, routine_id: pull.id }], changes: [] }])
  expect(where()).toBe(`/trener/programi/sablon/${template.body.id}`)
  act(() => root.unmount())

  await open('/trener/programi/unos')
  await paste('Noge\nPodizanje nogu 3x12')
  expect(host.textContent).toContain('Sigurno 1 od 1') // remembered
})

it('an athlete can save only some workouts and leave out the program', async () => {
  await open('/trening/unos')
  await paste(PROGRAM)
  await tap('Tačno: Podizanje nogu')
  expect(host.textContent).toContain('Sigurno 4 od 4')
  await act(async () => { host.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[1].click() })
  await act(async () => { host.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[2].click() })
  await tap('Sačuvaj 1 trening')
  expect(server.writes.map((w) => w.url)).toEqual(['/training/routines/?create_only=1'])
  expect(where()).toBe('/trening/moji')
})

it('a nutrition plan: one answer for every place, grams of a piece, and the rest as a note', async () => {
  server.plan = [{ weekday: 0, meal: 'lunch', saved_meal_id: 'old' }]
  window.confirm = vi.fn(() => true)
  await open('/ishrana/unos')
  await paste('Ponedeljak\nDoručak: 2 jaja, 100g grčki jogurt\nRučak: 2 velike tortilje + 50g frikom mix\nUtorak\nDoručak: 2 jaja, 100g grčki jogurt\nRučak: 150g grčki jogurt\nSalata po želji')
  expect(host.textContent).toContain('upiši grame')
  await tap('Promeni: 100g grčki jogurt')
  await tap('Grčki jogurt, punomasni')
  await type('input[aria-label^="Koliko grama ima jedan: Tortilja"]', '60')
  const totals = [...host.querySelectorAll('tfoot td')].map((td) => td.textContent)
  expect(totals[0]).toContain('600 kcal') // 2 × 50 g egg + 100 g yogurt + 2 × 60 g tortilla
  expect(host.textContent).toContain('2 stavke ostaju kao napomena')
  await tap('Stavi u moj plan')
  expect(window.confirm).toHaveBeenCalledOnce()
  const { meals, slots } = server.writes[0].body as unknown as { meals: { id: string; name: string; items: Record<string, string>[] }[]; slots: { weekday: number; meal: string; saved_meal_id: string }[] }
  expect(meals.map((m) => [m.name, ...m.items.map((i) => [i.food_id ?? i.name, i.grams ?? i.kcal])])).toEqual([
    ['Doručak', ['egg', '100.0'], ['y2', '100.0']],
    ['Ručak · Ponedeljak', ['tortilla', '120.0'], ['50g frikom mix', '0.0']],
    ['Ručak · Utorak', ['y2', '150.0'], ['Salata po želji', '0.0']],
  ])
  expect(slots.map((s) => [s.weekday, s.meal, meals.findIndex((m) => m.id === s.saved_meal_id)])).toEqual([[0, 'breakfast', 0], [0, 'lunch', 1], [1, 'breakfast', 0], [1, 'lunch', 2]])
  expect(where()).toBe('/ishrana/plan')
})

it('a screenshot is read like a file, with the picture and its doubtful numbers next to the result', async () => {
  picture.read.mockImplementation(async (_file: File, progress: (share: number) => void) => {
    progress(0.4)
    return { blocks: [{ kind: 'text', text: 'Push' }, { kind: 'text', text: 'Benč 4x6-10 80kg' }], doubtful: ['Benč 4x6-10 80kg'] }
  })
  await open('/trening/unos')
  const input = host.querySelector<HTMLInputElement>('input[type=file]')!
  Object.defineProperty(input, 'files', { value: [new File(['x'], 'plan.png', { type: 'image/png' })] })
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })) })
  await settle()
  expect(host.textContent).toContain('Uporedi sa slikom')
  expect(host.querySelector('img')!.src).toMatch(/^blob:/)
  expect([...host.querySelectorAll('li')].map((li) => li.textContent)).toContain('Benč 4x6-10 80kg')
  expect(host.textContent).toContain('Sigurno 1 od 1')
})

it('the wrong kind of file is offered where it belongs', async () => {
  await open('/ishrana/unos')
  await paste(PROGRAM)
  expect(host.textContent).toContain('Ovo liči na trening')
  await tap('Otvori u unosu treninga')
  expect(where()).toBe('/trening/unos')
  expect(host.textContent).toContain('Sigurno 3 od 4')
})

it('with a coach one\'s own plan cannot be imported', async () => {
  server.coach = { connected: true, allowed: true, coach_name: 'Ana', plan: null }
  await open('/ishrana/unos')
  expect(where()).toBe('/ishrana/plan')
})

const WEEKS = 'NEDELJA 1 - Adaptacija\nTrening A\nBenč 3x10 50kg tempo 3-1-1-0\nMrtvo dizanje 3x5 80kg\nNEDELJA 2\nTrening A\nBenč 3x10 52,5kg\nMrtvo dizanje 3x5 85kg\nNEDELJA 3 - ponavljanje nedelje 2'
type ProgramBody = { name: string; weeks?: Week[]; program_weeks?: Week[]; routines: { id: string; name: string; exercises: { exercise_id: string }[] }[] }
type Week = { days: { routine_id: string }[]; changes: { exercise_id: string; routine_id: string; scope: string; weight_kg: string }[]; notes: { routine_id: string | null; exercise_id: string | null; text: string }[] }

it('a program written out week by week: every week shown, then saved at once with its workouts, even after a lost answer', async () => {
  await open('/trening/unos')
  await paste(WEEKS)
  expect(host.textContent).toContain('3 nedelje · 3 treninga')
  expect(host.textContent).toContain('Ponavljanje nedelje 2')
  await tap('Nedelja 2')
  expect(host.textContent).toContain('+2,5 kg')
  expect(host.textContent).toContain('+5 kg')
  server.fail = 1
  await tap('Sačuvaj program (3 nedelje)')
  expect(host.textContent).toContain('greška: mreža')
  await tap('Sačuvaj program (3 nedelje)')
  const saves = server.writes.filter((w) => w.url === '/training/program/').map((w) => w.body as unknown as ProgramBody)
  expect(saves).toHaveLength(1)
  const [body] = saves
  expect(body.routines.map((r) => [r.name, r.exercises.map((e) => e.exercise_id)])).toEqual([['Trening A', ['bench-press', 'deadlift']]])
  const routine = body.routines[0].id
  expect(body.weeks!.map((w) => w.days.map((d) => d.routine_id))).toEqual([[routine], [routine], [routine]])
  expect(body.weeks![0].notes.map((n) => [n.routine_id, n.exercise_id, n.text])).toEqual([[null, null, 'Adaptacija'], [routine, 'bench-press', 'tempo 3-1-1-0']])
  expect(body.weeks!.map((w) => w.changes.map((c) => [c.exercise_id, c.routine_id, c.scope, c.weight_kg]))).toEqual([[], [['bench-press', routine, 'once', '2.50'], ['deadlift', routine, 'once', '5.00']], [['bench-press', routine, 'once', '2.50'], ['deadlift', routine, 'once', '5.00']]])
  // No workout saved on its own: the program brings them, in one request.
  expect(server.writes.filter((w) => w.url.startsWith('/training/routines/'))).toEqual([])
  expect(where()).toBe('/trening/program')
})

it('a trainer saves a program written out week by week as one program for clients', async () => {
  await open('/trener/programi/unos')
  await paste(WEEKS)
  await tap('Sačuvaj program (3 nedelje)')
  const [save] = server.writes
  const body = save.body as unknown as ProgramBody & { id: string }
  expect([save.url, body.program_weeks!.length, body.routines.length]).toEqual(['/coach/templates/?create_only=1', 3, 1])
  expect(where()).toBe(`/trener/programi/sablon/${body.id}`)
})

it('weeks described only in words: the first week is imported and the words are shown, not turned into numbers', async () => {
  await open('/trening/unos')
  await paste('Trening 1\nBenč 3x10\nNEDELJA 1- Adaptacija\nNEDELJA 2- Povećanje kilaže na svim vežbama')
  expect(host.textContent).toContain('Napredovanje opisano rečima')
  expect(host.textContent).toContain('NEDELJA 2- Povećanje kilaže na svim vežbama')
  expect(host.textContent).toContain('Sačuvaj 1 trening')
})

it('a multiweek correction rejects malformed numbers and out-of-range reps without changing the original', async () => {
  await open('/trening/unos')
  await paste(WEEKS)
  await tap('Potisak sa ravne klupe')
  for (const [field, invalid, original] of [
    ['sets', '8,5,5', '3'],
    ['kg', 'abc', '50'],
    ['low', '1001', '10'],
    ['high', '1001', '10'],
    ['rpe', '8,3', ''],
  ]) {
    await type(`input[name="value-${field}"]`, invalid)
    await tap('Sačuvaj')
    expect(document.querySelector('[role=dialog]')?.textContent).toContain('Proveri brojeve')
    expect(server.writes).toHaveLength(0)
    await type(`input[name="value-${field}"]`, original)
  }
  await type('input[name="value-kg"]', '52,5')
  await type('input[name="value-rpe"]', '8,5')
  await tap('Sačuvaj')
  expect(document.querySelector('[role=dialog]')).toBeNull()
  await tap('Sačuvaj program (3 nedelje)')
  const body = server.writes[0].body as unknown as { routines: { exercises: { sets: Record<string, unknown>[] }[] }[] }
  expect(body.routines[0].exercises[0].sets).toHaveLength(3)
  expect(body.routines[0].exercises[0].sets[0]).toMatchObject({ reps_min: 10, reps_max: 10, weight_kg: '52.50', rpe: '8.5' })
})

it('a timed multiweek correction enforces the server duration limit and accepts the boundary', async () => {
  await open('/trening/unos')
  await paste('NEDELJA 1\nTrening A\nPlank 3x30sek\nNEDELJA 2\nTrening A\nPlank 3x40sek')
  await tap('Plank')
  await type('input[name="value-seconds"]', '86401')
  await tap('Sačuvaj')
  expect(document.querySelector('[role=dialog]')?.textContent).toContain('Proveri brojeve')
  await type('input[name="value-seconds"]', '86400')
  await tap('Sačuvaj')
  expect(document.querySelector('[role=dialog]')).toBeNull()
  await tap('Sačuvaj program (2 nedelje)')
  const body = server.writes[0].body as unknown as { routines: { exercises: { sets: Record<string, unknown>[] }[] }[] }
  expect(body.routines[0].exercises[0].sets[0]).toMatchObject({ duration_seconds: 86400 })
  expect(body.routines[1].exercises[0].sets[0]).toMatchObject({ duration_seconds: 40 })
  const saved = server.writes[0].body as unknown as ProgramBody
  expect(saved.weeks![1].changes).toEqual([])
  expect(saved.weeks![1].days[0].routine_id).toBe(saved.routines[1].id)
})
