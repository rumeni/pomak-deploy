// @vitest-environment happy-dom
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, expect, it, vi } from 'vitest'

const unsent = vi.hoisted(() => ({ rows: [] as unknown[], plan: null as unknown }))
vi.mock('../coach/plansApi', () => ({ useMyPlan: () => ({ data: unsent.plan }) }))
vi.mock('../../lib/api', () => ({ api: { get: vi.fn(() => new Promise(() => undefined)) } }))
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ me: { id: 'u1', profile: { is_coach: false } } }) }))
vi.mock('../workout/outbox', () => ({ usePendingSessions: () => unsent.rows }))
vi.mock('../workout/ActiveWorkoutBanner', () => ({ ActiveWorkoutBanner: () => null }))

import i18n from '../../i18n'
import { TrainingPage } from './TrainingPage'

const html = () => renderToStaticMarkup(<QueryClientProvider client={new QueryClient()}><MemoryRouter><TrainingPage /></MemoryRouter></QueryClientProvider>)

beforeAll(async () => { await i18n.changeLanguage('sr') })

it('leads to the program, own workouts, suggestions and the history, in this order', () => {
  const links = [...html().matchAll(/<a[^>]* href="([^"]+)"/g)].map((m) => m[1])
  // Ready programs and single workouts share one entry (two tabs inside).
  expect(links).toEqual(['/trening/program', '/trening/moji', '/trening/predlozi/programi', '/trening/unos', '/trening/istorija'])
  expect(html()).toContain('Svi odrađeni treninzi.')
  expect(html()).not.toContain('Slobodan trening')
})

it('says when a finished workout has not been sent yet', () => {
  unsent.rows = [{}, {}]
  expect(html()).toContain('Još nije poslato: 2')
})

it('puts an upcoming assigned program before the personal program', () => {
  unsent.plan = { versions: [{ id: 'v1', name: 'P99', state: 'upcoming', valid_from: '2026-12-21', program_weeks: [[]] }] }
  try {
    const content = html()
    expect(content).toContain('Program od trenera')
    expect(content).toContain('P99')
    expect(content.indexOf('href="/trening/od-trenera"')).toBeLessThan(content.indexOf('href="/trening/program"'))
  } finally { unsent.plan = null }
})

it('does not claim there is no program before it is loaded or without internet', () => {
  expect(html()).not.toContain('Napravi plan treninga za više nedelja.')
  onlineManager.setOnline(false)
  try { expect(html()).toContain('Podaci nisu učitani.') } finally { onlineManager.setOnline(true) }
})
