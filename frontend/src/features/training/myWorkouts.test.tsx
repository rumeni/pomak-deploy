// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'

import type { Routine } from './api'

const server = vi.hoisted(() => ({ routines: [] as (Routine & { deleted?: boolean })[], fail: false }))
vi.mock('../../lib/api', () => ({
  api: {
    get: vi.fn(async () => ({ data: server.routines.filter((r) => !r.deleted).map((r) => ({ ...r })) })),
    delete: vi.fn(async (url: string) => {
      if (server.fail) throw new Error('offline')
      server.routines.find((r) => url.includes(r.id))!.deleted = true
    }),
    post: vi.fn(async (url: string) => { server.routines.find((r) => url.includes(r.id) && url.endsWith('/restore/'))!.deleted = false }),
  },
  errorMessage: () => 'Nema interneta.',
}))
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ me: { id: 'u1', profile: { is_coach: false } } }) }))
vi.mock('../coach/plansApi', () => ({ useMyPlan: () => ({ data: null, isLoading: false }) }))
vi.mock('./myProgramApi', () => ({ useMyProgram: () => ({ data: null, isLoading: false }) }))
vi.mock('../workout/useStartWorkout', () => ({ useStartWorkout: () => vi.fn() }))

import i18n from '../../i18n'
import { MyWorkoutsPage } from './MyWorkoutsPage'

let host: HTMLDivElement
let root: Root
const Where = () => <i data-path={useLocation().pathname} />
const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)) })
const card = () => [...host.querySelectorAll('a')].find((a) => a.textContent?.startsWith('Upper'))
const button = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === text)
const pointer = (type: string, x = 10) => act(async () => {
  card()!.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: 10, pointerType: 'touch' }))
})

beforeAll(async () => { await i18n.changeLanguage('sr') })
beforeEach(async () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  server.fail = false
  server.routines = ['Upper', 'Lower'].map((name) => ({ id: name.toLowerCase(), name, notes: '', exercises: [], created_at: '', updated_at: '' }))
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root.render(
    <QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={['/trening/moji']}><Where /><MyWorkoutsPage /></MemoryRouter></QueryClientProvider>,
  ))
  await wait(20)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

it('press and hold, delete, then bring it back', async () => {
  await pointer('pointerdown')
  await wait(560)
  await pointer('pointerup')
  await act(async () => { card()!.click() }) // the tap that ends the hold does not open the workout
  expect(host.querySelector('i')!.dataset.path).toBe('/trening/moji')

  await act(async () => { button('Obriši trening')!.click() })
  await wait(30)
  expect(card()).toBeUndefined()
  expect(host.textContent).toContain('Trening je obrisan')

  await act(async () => { button('Vrati')!.click() })
  await wait(30)
  expect(card()).toBeTruthy()
  expect(host.textContent).not.toContain('Trening je obrisan')
})

it('a tap still opens the workout, and scrolling is not a hold', async () => {
  await pointer('pointerdown')
  await pointer('pointermove', 60)
  await wait(560)
  expect(button('Obriši trening')).toBeUndefined()
  await pointer('pointerup', 60)
  await act(async () => { card()!.click() })
  expect(host.querySelector('i')!.dataset.path).toBe('/trening/rutine/upper')
})

it('the visible button opens the same options, for a computer and the keyboard', async () => {
  await act(async () => { document.querySelector<HTMLButtonElement>('[aria-label="Opcije: Upper"]')!.click() })
  expect(button('Obriši trening')).toBeTruthy()
  expect(button('Izmeni trening')).toBeTruthy()
})

it('keeps the workout and says why when it could not be deleted', async () => {
  server.fail = true
  await act(async () => { card()!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })) })
  await act(async () => { button('Obriši trening')!.click() })
  await wait(30)
  expect(document.querySelector('[role=dialog]')?.textContent).toContain('Nema interneta.')
  expect(card()).toBeTruthy()
})
