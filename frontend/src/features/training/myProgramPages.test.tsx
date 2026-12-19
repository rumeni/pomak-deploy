// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Exercise, Routine } from './api'
import type { MyProgram } from './myProgram'

// A tiny fake server: the program is saved whole, with a new revision each time.
const server = vi.hoisted(() => ({
  program: null as MyProgram | null, schedule: [] as { weekday: number; routine_id: string; name: string }[], routines: [] as Routine[], puts: 0, fail: false, scheduleFails: false,
}))
const start = vi.hoisted(() => vi.fn(async () => undefined))

vi.mock('../../lib/api', () => ({
  api: {
    get: vi.fn(async (url: string) => {
      if (url === '/training/program/') return { data: { program: server.program } }
      if (url === '/training/schedule/' && server.scheduleFails) throw new Error('500')
      if (url === '/training/schedule/') return { data: { days: server.schedule } }
      if (url === '/training/routines/') return { data: server.routines }
      if (url === '/training/programs/' || url === '/training/suggested-workouts/') return { data: [] }
      throw new Error(`unexpected GET ${url}`)
    }),
    put: vi.fn(async (_url: string, body: MyProgram) => {
      if (server.fail) throw new Error('409')
      server.puts += 1
      server.program = { ...structuredClone(body), revision: `r${server.puts}` }
      return { data: { program: server.program } }
    }),
    post: vi.fn(async (_url: string, body: { next_slot: NonNullable<MyProgram['next_slot']> }) => {
      if (!server.program) throw new Error('404')
      server.program = { ...server.program, skipped_weeks: { '1': 0 }, next_slot: { ...body.next_slot, week: 2 } }
      return { data: { program: server.program } }
    }),
    delete: vi.fn(async () => { server.program = null; server.schedule = [] }),
  },
  errorMessage: () => 'Program je promenjen na drugom uređaju.',
  scopeIsCurrent: () => true,
}))
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ me: { id: 'u1', profile: { is_coach: false } } }) }))
vi.mock('../coach/plansApi', async (original) => ({ ...(await original<typeof import('../coach/plansApi')>()), useMyPlan: () => ({ data: null, isFetched: true }) }))
vi.mock('../workout/useStartWorkout', () => ({ useStartWorkout: () => start }))

import i18n from '../../i18n'
import { MyProgramPage } from './MyProgramPage'
import { ProgramWeekPage } from './ProgramWeekPage'
import { ProgramWorkoutPage } from './ProgramWorkoutPage'
import { ProgressionPage } from './ProgressionPage'

const bench: Exercise = { id: 'bench', name: 'Potisak', aliases: '', equipment: 'barbell', measurement: 'weight_reps', load_mode: 'total', muscle: 'chest', instructions: '', is_custom: false }
const set = { set_type: 'working' as const, reps_min: 10, reps_max: 10, weight_kg: '50.00', duration_seconds: null, distance_m: null, rpe: null }
const upper: Routine = { id: 'upper', name: 'Upper', notes: '', created_at: '', updated_at: '', exercises: [{ exercise: bench, rest_seconds: 90, notes: '', sets: [set, set, set] }] }

let host: HTMLDivElement
let root: Root
const Where = () => <i data-path={useLocation().pathname} />
const path = () => host.querySelector('[data-path]')?.getAttribute('data-path')

async function open(url: string, state?: unknown) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  root = createRoot(host)
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[{ pathname: url.split('?')[0], search: url.includes('?') ? `?${url.split('?')[1]}` : '', state }]}>
          <Where />
          <Routes>
            <Route path="/trening/program" element={<MyProgramPage />} />
            <Route path="/trening/program/progresija" element={<ProgressionPage />} />
            <Route path="/trening/program/nedelja/:week" element={<ProgramWeekPage />} />
            <Route path="/trening/program/nedelja/:week/:weekday" element={<ProgramWorkoutPage />} />
            <Route path="*" element={null} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
  })
  await settle()
}
const settle = async () => {
  for (let i = 0; i < 8; i++) await act(async () => { await new Promise((r) => setTimeout(r, 2)) })
}
const find = (text: string) => [...document.querySelectorAll<HTMLElement>('button, a')].find((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').trim().startsWith(text))
async function tap(text: string) {
  const element = find(text)
  if (!element) throw new Error(`no "${text}" in: ${document.body.textContent}`)
  await act(async () => { element.click() })
  await settle()
}

const values = () => [...document.querySelectorAll<HTMLInputElement>('[role=dialog] input')].map((i) => i.value)

beforeAll(async () => { await i18n.changeLanguage('sr') })
beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  Object.assign(server, { program: null, schedule: [], routines: [upper], puts: 0, fail: false, scheduleFails: false })
  start.mockClear()
  host = document.createElement('div')
  document.body.appendChild(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('My program', () => {
  it('skips a week only after confirmation and does not mark it completed', async () => {
    const week: MyProgram['weeks'][number] = { days: [{ weekday: 0, routine_id: 'upper' }], changes: [] }
    server.program = { name: 'Plan', starts_on: '2026-12-18', revision: 'r1', weeks: [week, week],
      next_slot: { program_id: 'p1', starts_on: '2026-12-18', week: 1, weekday: 0, cycle: 0, routine_id: 'upper' } }
    const confirm = vi.fn(() => false)
    vi.stubGlobal('confirm', confirm)
    try {
      await open('/trening/program')
      await tap('Započni sledeću nedelju')
      expect(server.program?.next_slot?.week).toBe(1)
      confirm.mockReturnValue(true)
      await tap('Započni sledeću nedelju')
      expect(server.program?.next_slot?.week).toBe(2)
      expect(host.textContent).toContain('Preskočena')
      expect(host.textContent).toContain('0/1')
      expect(find('Započni sledeću nedelju')).toBeUndefined()
    } finally { vi.unstubAllGlobals() }
  })

  it('from nothing to week 2 with +2 reps: the week opens its workout with both actions', async () => {
    await open('/trening/program')
    expect(host.textContent).toContain('Nedelja 1')
    expect(server.puts).toBe(0) // looking does not save anything

    await tap('Nedelja 1')
    await tap('Dodaj trening: Trening 1')
    await tap('Upper')
    expect(server.program?.weeks).toEqual([{ days: [{ weekday: 0, routine_id: 'upper' }], changes: [], notes: [] }])

    await tap('Nazad')
    await tap('+ Dodaj nedelju')
    await tap('Isti treninzi kao u nedelji 1')
    expect(path()).toBe('/trening/program/nedelja/2')

    await tap('+ Dodaj izmenu')
    expect(values()).toEqual(['10', '50', '3', '']) // as in week 1
    await tap('Povećaj: Potisak, rep')
    await tap('Povećaj: Potisak, rep')
    expect(values()).toEqual(['12', '50', '3', ''])
    await tap('Sačuvaj')
    expect(server.program?.weeks[1].changes).toEqual([{ exercise_id: 'bench', scope: 'onward', reps: 2, weight_kg: '0.00', sets: 0, seconds: 0, rpe: '0.0' }])
    expect(host.textContent).toContain('Potisak: +2 pon.')

    await tap('Upper')
    expect(path()).toBe('/trening/program/nedelja/2/0')
    expect(host.textContent).toContain('3 × 12 · 50 kg')
    expect(host.textContent).toContain('početni plan: 3 × 10 · 50 kg')
    expect(find('Izmeni trening')).toBeTruthy()
    await tap('Započni trening')
    const [routine, options] = start.mock.calls[0] as unknown as [Routine, { planFirst: boolean }]
    expect([routine.id, routine.exercises[0].sets[0].reps_min, options]).toEqual(['upper', 12, { planFirst: true }])
  })

  it('starts with the days of the earlier weekly schedule', async () => {
    server.schedule = [{ weekday: 2, routine_id: 'upper', name: 'Upper' }]
    await open('/trening/program')
    expect(host.textContent).toContain('Upper')
    await tap('+ Dodaj nedelju')
    await tap('Prazna nedelja')
    expect(server.program?.weeks.map((w) => w.days)).toEqual([[{ weekday: 2, routine_id: 'upper' }], []])
  })

  it('a schedule that did not load is an error, not an empty program to save over it', async () => {
    server.scheduleFails = true
    await open('/trening/program')
    expect(host.textContent).toContain('Treninzi nisu učitani')
    expect(find('+ Dodaj nedelju')).toBeUndefined()
  })

  it('deleting does not bring the older schedule back from the cache', async () => {
    server.schedule = [{ weekday: 2, routine_id: 'upper', name: 'Upper' }]
    window.confirm = () => true
    await open('/trening/program') // the schedule is loaded and cached
    await tap('+ Dodaj nedelju')
    await tap('Isti treninzi kao u nedelji 1')
    await tap('Nazad')
    await tap('Obriši program')
    expect(server.program).toBeNull()
    expect(host.textContent).toContain('Još nema treninga')
    expect(host.textContent).not.toContain('Upper')
  })

  it('a workout made for a day comes back onto that day, once', async () => {
    await open('/trening/program/nedelja/1?dan=4', { createdRoutineId: 'upper' })
    expect(server.program?.weeks[0].days).toEqual([{ weekday: 4, routine_id: 'upper' }])
    expect(server.puts).toBe(1)
  })
})

describe('changes', () => {
  beforeEach(() => {
    const days = [{ weekday: 0 as const, routine_id: 'upper' }]
    server.program = {
      name: 'Snaga', starts_on: '2026-12-14', revision: 'r0',
      weeks: [{ days, changes: [] }, { days, changes: [{ exercise_id: 'bench', scope: 'onward', reps: 2, weight_kg: '0.00', sets: 0, seconds: 0 }] }, { days, changes: [] }],
    }
  })

  it('shows completed training slots without calendar dates or a start selector', async () => {
    server.program!.next_slot = { program_id: 'p', starts_on: server.program!.starts_on, week: 2, weekday: 3, cycle: 0, routine_id: 'upper' }
    server.program!.weeks[1].days = [{ weekday: 0, routine_id: 'upper' }, { weekday: 3, routine_id: 'upper' }]
    await open('/trening/program')
    expect(host.querySelector('[name="program-start"]')).toBeNull()
    expect(host.textContent).not.toContain('14. 12. 2026.')
    expect(host.textContent).toContain('1/2')
    expect(host.textContent).toContain('1/1')
  })

  it('removes a week directly from progression, only after confirmation', async () => {
    await open('/trening/program/progresija')
    await tap('Opcije: Nedelja 2')
    expect(document.querySelector('[role=dialog]')?.textContent).toContain('Ukloniti nedelju 2?')
    expect(server.puts).toBe(0)
    await tap('Zatvori')
    expect(server.program?.weeks).toHaveLength(3)
    await tap('Opcije: Nedelja 2')
    await tap('Ukloni nedelju')
    expect(server.program?.weeks).toHaveLength(2)
    expect(server.program?.weeks[1].changes).toEqual([])
    expect(host.textContent).not.toContain('Nedelja 3')
    expect(path()).toBe('/trening/program/progresija')
    expect(document.querySelector('[role=dialog]')).toBeNull()
  })

  it('removes weeks from the overview without opening them and protects the only week', async () => {
    await open('/trening/program')
    await tap('Opcije: Nedelja 3')
    await tap('Ukloni nedelju')
    expect(server.program?.weeks).toHaveLength(2)
    await tap('Opcije: Nedelja 2')
    await tap('Ukloni nedelju')
    expect(server.program?.weeks).toHaveLength(1)
    expect(find('Opcije: Nedelja 1')).toBeUndefined()
    expect(path()).toBe('/trening/program')
  })

  it('all weeks are entered on the progression screen; an existing change can be removed', async () => {
    await open('/trening/program/progresija')
    expect(host.textContent).toContain('Potisak: +2 pon.')
    await tap('Potisak: +2 pon.')
    await tap('Ukloni izmenu')
    expect(server.program?.weeks[1].changes).toEqual([])
  })

  it('a change for one workout stays for that workout when it is edited; the week shows its notes', async () => {
    const days = [{ weekday: 0 as const, routine_id: 'upper' }]
    server.program = {
      name: 'Uvezen', starts_on: '2026-12-14', revision: 'r0',
      weeks: [{ days, changes: [], notes: [] }, {
        days, changes: [{ exercise_id: 'bench', routine_id: 'upper', occurrence: null, scope: 'once', reps: 2, weight_kg: '0.00', sets: 0, seconds: 0, rpe: '0.0' }],
        notes: [{ routine_id: null, exercise_id: null, occurrence: null, text: 'Deload' }, { routine_id: 'upper', exercise_id: 'bench', occurrence: null, text: 'Tempo 3-1-1-0' }],
      }],
    }
    await open('/trening/program/nedelja/2')
    expect(host.textContent).toContain('Napomene ove nedelje')
    expect(host.textContent).toContain('Upper · PotisakTempo 3-1-1-0')
    await tap('Potisak: +2 pon. (samo ove nedelje) · samo u treningu „Upper“')
    expect(document.querySelector('[role=dialog]')?.textContent).toContain('samo u treningu „Upper“')
    await tap('Sačuvaj')
    expect(server.program?.weeks[1].changes).toEqual([expect.objectContaining({ exercise_id: 'bench', routine_id: 'upper', occurrence: null, reps: 2 })])
    expect(server.program?.weeks[1].notes).toHaveLength(2)
  })

  it('a change of every exercise of one workout keeps its workout when it is edited', async () => {
    const days = [{ weekday: 0 as const, routine_id: 'upper' }]
    server.program = {
      name: 'Uvezen', starts_on: '2026-12-14', revision: 'r0',
      weeks: [{ days, changes: [], notes: [] }, { days, changes: [{ exercise_id: null, routine_id: 'upper', occurrence: null, scope: 'once', reps: 2, weight_kg: '0.00', sets: 0, seconds: 0, rpe: '0.0' }], notes: [] }],
    }
    await open('/trening/program/nedelja/2')
    await tap('Sve vežbe: +2 pon. (samo ove nedelje) · samo u treningu „Upper“')
    await tap('Sačuvaj')
    expect(server.program?.weeks[1].changes).toEqual([expect.objectContaining({ exercise_id: null, routine_id: 'upper', reps: 2 })])
  })

  it('editing offers the progression first, and can take the workout off the day', async () => {
    await open('/trening/program/nedelja/3/0')
    expect(host.textContent).toContain('3 × 12 · 50 kg')
    await tap('Izmeni trening')
    expect(document.body.textContent).toContain('Promeni ponavljanja, težinu ili serije')
    expect(document.body.textContent).toContain('Važi za sve nedelje programa.')
    await tap('Ukloni trening iz ovog dana')
    expect(server.program?.weeks.map((w) => w.days.length)).toEqual([1, 1, 0])
    expect(path()).toBe('/trening/program/nedelja/3')
  })

  it('a workout of the week opens into its exercises, and every number can be stepped or typed', async () => {
    const lower: Routine = { ...upper, id: 'lower', name: 'Lower', exercises: [...upper.exercises, { ...upper.exercises[0], exercise: { ...bench, id: 'squat', name: 'Čučanj' }, sets: [{ ...set, rpe: '7.5' }] }] }
    server.routines = [upper, lower]
    server.program!.weeks[2].days.push({ weekday: 3, routine_id: 'lower' })
    await open('/trening/program/nedelja/3')
    await tap('+ Dodaj izmenu')
    expect(values()).toEqual([]) // closed until a workout is tapped
    await act(async () => { [...document.querySelectorAll<HTMLElement>('[role=dialog] [aria-expanded]')].find((b) => b.textContent!.startsWith('Lower'))!.click() })
    expect(values()).toEqual(['12', '50', '3', '', '10', '50', '1', '7,5'])
    expect(document.body.textContent).toContain('Menja se zajedno i u treningu: Upper')
    await tap('Povećaj: Čučanj, kg')
    await tap('Povećaj: Čučanj, set')
    await tap('Povećaj: Čučanj, RPE')
    const weight = document.querySelector<HTMLInputElement>('[aria-label="Potisak: kg"]')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(weight, '57,5')
      weight.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(values()).toEqual(['12', '57,5', '3', '', '10', '50,5', '2', '8,5'])
    await tap('Sačuvaj')
    expect(server.program?.weeks[2].changes).toEqual([
      { exercise_id: 'squat', scope: 'onward', reps: 0, weight_kg: '0.50', sets: 1, seconds: 0, rpe: '1.0' },
      { exercise_id: 'bench', scope: 'onward', reps: 0, weight_kg: '7.50', sets: 0, seconds: 0, rpe: '0.0' },
    ])
    expect(host.textContent).toContain('Čučanj: +1 ser. · +0,5 kg · +1 RPE')
  })

  it('shows why a save was refused and keeps the sheet open', async () => {
    server.fail = true
    await open('/trening/program/nedelja/3')
    await tap('+ Dodaj izmenu')
    await tap('Povećaj: Potisak, kg')
    await tap('Sačuvaj')
    expect(document.querySelector('[role=dialog]')?.textContent).toContain('Program je promenjen na drugom uređaju.')
    expect(server.puts).toBe(0)
  })

  it('holding a workout takes it off the day without opening it, and undo puts it back', async () => {
    await open('/trening/program/nedelja/2')
    await act(async () => { find('Upper')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })) })
    expect(path()).toBe('/trening/program/nedelja/2')
    await tap('Ukloni trening iz ovog dana')
    expect(server.program?.weeks.map((w) => w.days.length)).toEqual([1, 0, 1])
    expect(host.textContent).toContain('Uklonjeno: Trening 1')
    await tap('Vrati')
    expect(server.program?.weeks.map((w) => w.days.length)).toEqual([1, 1, 1])
    expect(host.textContent).not.toContain('Uklonjeno')
  })

  it('a week or a day that is not in the program leads back', async () => {
    await open('/trening/program/nedelja/9')
    expect(path()).toBe('/trening/program')
  })
})
