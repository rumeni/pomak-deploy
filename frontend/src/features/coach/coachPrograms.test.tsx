// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'

import type { Routine } from '../training/api'
import type { ProgramTemplate, TemplateInput } from './plansApi'

const server = vi.hoisted(() => ({
  templates: [] as (ProgramTemplate & { deleted?: boolean })[], routines: [] as (Routine & { deleted?: boolean })[],
  writes: [] as { method: string; url: string; body?: Record<string, unknown> }[], revision: 0,
}))
vi.mock('../../lib/api', () => {
  const save = (id: string, body: TemplateInput): ProgramTemplate => {
    const template = { ...body, id, days: [], updated_at: `r${++server.revision}` } as ProgramTemplate
    server.templates = [...server.templates.filter((x) => x.id !== id), template]
    return template
  }
  const item = (url: string) => [...server.templates, ...server.routines].find((x) => url.includes(x.id))!
  return {
    api: {
      get: vi.fn(async (url: string) => ({
        data: url.includes('/templates/') ? server.templates.filter((x) => !x.deleted) : url.includes('/routines/') ? server.routines.filter((x) => !x.deleted) : [],
      })),
      post: vi.fn(async (url: string, body?: TemplateInput & { id: string }) => {
        server.writes.push({ method: 'post', url, body: body as never })
        if (url.endsWith('/restore/')) { item(url).deleted = false; return { data: item(url) } }
        return { data: save(body!.id, body!) }
      }),
      put: vi.fn(async (url: string, body: TemplateInput) => {
        server.writes.push({ method: 'put', url, body: body as never })
        return { data: save(url.split('/')[3], body) }
      }),
      delete: vi.fn(async (url: string) => { server.writes.push({ method: 'delete', url }); item(url).deleted = true }),
    },
    errorMessage: () => 'greška',
  }
})
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ me: { id: 'c1', profile: { is_coach: true } } }) }))
vi.mock('../workout/useStartWorkout', () => ({ useStartWorkout: () => vi.fn() }))
vi.mock('./SpaceSwitch', () => ({ CoachHeader: () => null }))

import i18n from '../../i18n'
import { CoachProgramsPage } from './CoachProgramsPage'
import { TemplateEditorPage } from './TemplateEditorPage'
import { TemplateWeekPage } from './TemplateWeekPages'

const upper: Routine = {
  id: 'upper', name: 'Upper', notes: '', created_at: '', updated_at: '',
  exercises: [{
    exercise: { id: 'bench', name: 'Potisak', aliases: '', equipment: 'barbell', measurement: 'weight_reps', load_mode: 'total', muscle: 'chest', instructions: '', is_custom: false },
    rest_seconds: 90, notes: '', sets: [{ set_type: 'working', reps_min: 8, reps_max: 8, weight_kg: '50.00', duration_seconds: null, distance_m: null }],
  }],
}
let host: HTMLDivElement
let root: Root
const Where = () => <i id="where">{useLocation().pathname}</i>
const path = () => host.querySelector('#where')!.textContent!
const settle = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise((r) => setTimeout(r, 2)) }) }
const find = (text: string) => [...document.querySelectorAll<HTMLElement>('button, a')].find((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').trim().startsWith(text))
const tap = async (text: string) => {
  const element = find(text)
  if (!element) throw new Error(`no "${text}" in: ${document.body.textContent}`)
  await act(async () => { element.click() })
  await settle()
}
const open = async (url: string) => {
  root = createRoot(host)
  await act(async () => root.render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[url]}>
        <Where />
        <Routes>
          <Route path="/trener/programi" element={<CoachProgramsPage />} />
          <Route path="/trener/programi/sablon/:id" element={<TemplateEditorPage />} />
          <Route path="/trener/programi/sablon/:id/progresija" element={<TemplateWeekPage screen="progression" />} />
          <Route path="/trener/programi/sablon/:id/nedelja/:week" element={<TemplateWeekPage screen="week" />} />
          <Route path="/trener/programi/sablon/:id/nedelja/:week/:weekday" element={<TemplateWeekPage screen="workout" />} />
          <Route path="*" element={null} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  ))
  await settle()
}

beforeAll(async () => { await i18n.changeLanguage('sr') })
beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  Object.assign(server, { templates: [], routines: [{ ...upper }], writes: [], revision: 0 })
  host = document.createElement('div')
  document.body.appendChild(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

it('a new program has Nedelja 1 at once, then week 2 with more weight, as in the athlete\'s program', async () => {
  await open('/trener/programi')
  await tap('Novi program')
  expect(host.textContent).toContain('Nedelja 1')
  expect(server.writes).toEqual([]) // looking saves nothing
  const name = host.querySelector<HTMLInputElement>('[name="template-name"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(name, 'Snaga')
    name.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await tap('Nedelja 1')
  const id = server.templates[0].id
  expect(path()).toBe(`/trener/programi/sablon/${id}/nedelja/1`)
  await tap('Dodaj trening: Ponedeljak')
  await tap('Upper')
  await tap('Nazad')
  await tap('+ Dodaj nedelju')
  await tap('Isti treninzi kao u nedelji 1')
  expect(path()).toBe(`/trener/programi/sablon/${id}/nedelja/2`)
  await tap('+ Dodaj izmenu')
  for (let i = 0; i < 5; i++) await tap('Povećaj: Potisak, kg')
  await tap('Sačuvaj')
  expect(server.templates).toHaveLength(1)
  expect(server.templates[0]).toMatchObject({
    name: 'Snaga', weeks: null,
    program_weeks: [
      { days: [{ weekday: 0, routine_id: 'upper' }], changes: [] },
      { days: [{ weekday: 0, routine_id: 'upper' }], changes: [{ exercise_id: 'bench', scope: 'onward', weight_kg: '2.50' }] },
    ],
  })
  // Every edit names the version it was made on.
  expect(server.writes.slice(1).map((w) => w.body!.revision)).toEqual(['r1', 'r2', 'r3'])

  await tap('Upper')
  expect(host.textContent).toContain('52,5 kg')
  expect(find('Započni trening')).toBeUndefined() // the client trains it, not the coach
})

it('the coach can delete a week directly in a template progression', async () => {
  const week = { days: [{ weekday: 0 as const, routine_id: 'upper' }], changes: [] }
  server.templates = [{ id: 'p1', name: 'Snaga', notes: '', weeks: 3, days: [], program_weeks: [week, week, week], updated_at: 'r0' }]
  await open('/trener/programi/sablon/p1/progresija')
  await tap('Opcije: Nedelja 2')
  await tap('Ukloni nedelju')
  expect(server.templates[0].program_weeks).toHaveLength(2)
  expect(server.templates[0].weeks).toBe(2)
  expect(path()).toBe('/trener/programi/sablon/p1/progresija')
})

it('the program can end after its last week', async () => {
  server.templates = [{ id: 'p1', name: 'Snaga', notes: '', weeks: null, days: [], program_weeks: [{ days: [], changes: [] }, { days: [], changes: [] }], updated_at: 'r0' }]
  await open('/trener/programi/sablon/p1')
  expect(find('Dodeli klijentima')).toBeUndefined() // nothing to train yet
  await tap('Program se završava')
  expect(server.templates[0].weeks).toBe(2)
})

it('a second edit made before the first is saved does not undo it', async () => {
  server.templates = [{ id: 'p1', name: 'Snaga', notes: '', weeks: null, days: [], program_weeks: [{ days: [], changes: [] }], updated_at: 'r0' }]
  await open('/trener/programi/sablon/p1')
  const notes = host.querySelector('textarea')!
  await act(async () => {
    find('Program se završava')!.click()
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(notes, 'Beleška')
    notes.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => { notes.dispatchEvent(new FocusEvent('focusout', { bubbles: true })) })
  await settle()
  expect(server.writes).toHaveLength(2)
  expect(server.templates[0]).toMatchObject({ notes: 'Beleška', weeks: 1 })
})

it('holding a program or a workout deletes it without opening it, and undo brings it back', async () => {
  server.templates = [{ id: 'p1', name: 'Snaga', notes: '', weeks: null, days: [], program_weeks: [{ days: [], changes: [] }], updated_at: 'r0' }]
  await open('/trener/programi')
  const hold = (text: string) => act(async () => { find(text)!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })) })
  await hold('Snaga')
  await tap('Obriši program')
  expect(find('Snaga')).toBeUndefined()
  expect(host.textContent).toContain('Program je obrisan')
  await tap('Vrati')
  expect(find('Snaga')).toBeTruthy()

  await tap('Opcije: Upper') // the button does the same as holding
  await tap('Obriši')
  expect(find('Upper')).toBeUndefined()
  await tap('Vrati')
  expect(find('Upper')).toBeTruthy()
  expect(path()).toBe('/trener/programi')
})

it('says "Saved" only when what is on screen is saved, and leads to the first workout', async () => {
  server.templates = [{ id: 'p1', name: 'Snaga', notes: '', weeks: null, days: [], program_weeks: [{ days: [], changes: [] }], updated_at: 'r0' }]
  await open('/trener/programi/sablon/p1')
  const status = () => host.querySelector('[role="status"]')!.textContent
  expect(status()).toBe('Izmene se čuvaju same')
  await tap('Program se završava')
  expect(status()).toBe('Sačuvano')
  const name = host.querySelector<HTMLInputElement>('[name="template-name"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(name, 'Snaga 2')
    name.dispatchEvent(new Event('input', { bubbles: true }))
  })
  expect(status()).toBe('Čuva se kad završiš unos')
  await act(async () => { name.dispatchEvent(new FocusEvent('focusout', { bubbles: true })) })
  await settle()
  expect(server.templates[0].name).toBe('Snaga 2')
  expect(status()).toBe('Sačuvano')
  await tap('Dodaj prvi trening')
  expect(path()).toBe('/trener/programi/sablon/p1/nedelja/1')
})
