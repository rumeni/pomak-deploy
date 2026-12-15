// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, expect, it, vi } from 'vitest'

const unsent = vi.hoisted(() => ({ rows: [] as unknown[] }))
vi.mock('../../lib/api', () => ({ api: { get: vi.fn(() => new Promise(() => undefined)) } }))
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ me: { id: 'u1', profile: { is_coach: false } } }) }))
vi.mock('../workout/outbox', () => ({ usePendingSessions: () => unsent.rows }))
vi.mock('../workout/ActiveWorkoutBanner', () => ({ ActiveWorkoutBanner: () => null }))

import i18n from '../../i18n'
import { TrainingPage } from './TrainingPage'

const html = () => renderToStaticMarkup(<QueryClientProvider client={new QueryClient()}><MemoryRouter><TrainingPage /></MemoryRouter></QueryClientProvider>)

beforeAll(async () => { await i18n.changeLanguage('sr') })

it('leads to the program, own workouts, suggestions and the history, in this order', () => {
  const links = [...html().matchAll(/href="([^"]+)"/g)].map((m) => m[1])
  // Ready programs and single workouts share one entry (two tabs inside).
  expect(links).toEqual(['/trening/program', '/trening/moji', '/trening/predlozi/programi', '/trening/unos', '/trening/istorija'])
  expect(html()).toContain('Svi odrađeni treninzi.')
  expect(html()).not.toContain('Slobodan trening')
})

it('says when a finished workout has not been sent yet', () => {
  unsent.rows = [{}, {}]
  expect(html()).toContain('Još nije poslato: 2')
})
