// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { CoachResults, ResultDistribution } from './resultsApi'

const state = vi.hoisted(() => ({ now: null as unknown, targets: [] as unknown[], enabled: [] as boolean[], missing: [] as string[] }))
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ me: { id: 'u1', profile: {} } }) }))
vi.mock('../../lib/api', () => ({ api: {}, errorMessage: () => '' }))
vi.mock('../progress/bodyData', () => ({ useBodyData: (on: boolean) => { state.enabled.push(on); return { now: on ? state.now : null, experience: 'intermediate', loading: false, error: null, retry: () => {}, missing: on ? state.missing : [], missingProfile: [] } } }))
vi.mock('../target/api', () => ({ useTargets: () => ({ data: state.targets }), normalizeGoal: (g: string) => g }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, o?: Record<string, unknown>) => (o ? `${key}(${Object.values(o).join(',')})` : key), i18n: { language: 'sr' } }),
}))

const { CoachProjection } = await import('./CoachProjection')

const loss = (extra: Partial<ResultDistribution> = {}): ResultDistribution => ({ service: null, goal: 'fat_loss', count: 12, median_pct: -6, low_pct: -8, high_pct: -4, weeks: 12, weeks_min: 9, weeks_max: 16, ...extra })
const results = (d: ResultDistribution[]): CoachResults => ({ items: [], distributions: d, min_group: 10 })

let root: Root | null = null
let host: HTMLDivElement
const text = () => host.textContent ?? ''
const outlines = () => host.querySelectorAll('svg[viewBox="0 0 100 220"]')
const tab = (label: string) => [...host.querySelectorAll('[role="tab"]')].find((b) => b.textContent === label) as HTMLButtonElement

async function render(r?: CoachResults) {
  root = createRoot(host)
  await act(async () => {
    root!.render(<MemoryRouter><CoachProjection coachName="Ana" results={r} services={[{ id: 'p1', name: 'Paket 10' } as never]} /></MemoryRouter>)
  })
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  localStorage.clear()
  state.now = { sex: 'male', heightCm: 180, weightKg: 100, waistCm: 98, neckCm: 41 }
  state.targets = []
  state.enabled = []
  state.missing = []
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  if (root) act(() => root!.unmount())
  root = null
  host.remove()
})

describe('how it could look with this coach', () => {
  it('loads nothing of the viewer before opt-in', async () => {
    await render(results([loss()]))
    expect(state.enabled.every((e) => !e)).toBe(true)
    expect(outlines()).toHaveLength(0)
  })

  it('applies the real spread to the viewer’s weight, for the length those results took', async () => {
    localStorage.setItem('pomak.silhouette.u1', 'on')
    await render(results([loss()]))
    // −8 % … −4 % of 100 kg in 12 weeks.
    expect(text()).toContain('body.range(92 kg,96 kg)')
    expect(text()).toContain('body.inWeeks(12)')
    expect(text()).toContain('coachSpace.projection.basis(12,')
    expect(text()).toContain('coachSpace.results.bias')
  })

  it('a package with its own results can be chosen', async () => {
    localStorage.setItem('pomak.silhouette.u1', 'on')
    await render(results([loss(), loss({ service: 'p1', count: 10, low_pct: -10, high_pct: -6, median_pct: -8 })]))
    await act(async () => { tab('Paket 10').click() })
    expect(text()).toContain('body.range(90 kg,94 kg)')
    expect(text()).toContain('coachSpace.projection.basisPackage(10,')
  })

  it('shows the viewer’s own goal first, and never mixes goals', async () => {
    localStorage.setItem('pomak.silhouette.u1', 'on')
    state.targets = [{ valid_from: '2026-01-01', inputs: { goal: 'muscle_gain' } }]
    await render(results([loss(), loss({ goal: 'muscle_gain', median_pct: 3, low_pct: 2, high_pct: 4 })]))
    expect(tab('coachSpace.results.goal_muscle_gain').getAttribute('aria-selected')).toBe('true')
    expect(text()).toContain('body.range(102 kg,104 kg)')
  })

  it('a faster spread than is safe is held to the weekly limits', async () => {
    localStorage.setItem('pomak.silhouette.u1', 'on')
    await render(results([loss({ low_pct: -30, median_pct: -25, high_pct: -20, weeks: 4 })]))
    // At most 1 % a week: 100 · 0,99^4 ≈ 96,1 kg.
    expect(text()).toContain('body.range(96,1 kg,96,1 kg)')
  })

  it('without enough results, nothing is projected', async () => {
    localStorage.setItem('pomak.silhouette.u1', 'on')
    await render(results([]))
    expect(text()).toContain('coachSpace.projection.notEnough(Ana,10)')
    expect(outlines()).toHaveLength(0)
  })

  it('needs the measured body (neck and waist), not the rough estimate', async () => {
    localStorage.setItem('pomak.silhouette.u1', 'on')
    state.missing = ['neck']
    await render(results([loss()]))
    expect(text()).toContain('coachSpace.projection.missing')
    expect(outlines()).toHaveLength(0)
  })

  it('a chosen goal that disappears falls back instead of breaking', async () => {
    localStorage.setItem('pomak.silhouette.u1', 'on')
    await render(results([loss(), loss({ goal: 'muscle_gain', median_pct: 3, low_pct: 2, high_pct: 4 })]))
    await act(async () => { tab('coachSpace.results.goal_muscle_gain').click() })
    await act(async () => {
      root!.render(<MemoryRouter><CoachProjection coachName="Ana" results={results([loss()])} /></MemoryRouter>)
    })
    expect(text()).toContain('body.range(92 kg,96 kg)')
  })

  it('different lengths are separate choices, never mixed', async () => {
    localStorage.setItem('pomak.silhouette.u1', 'on')
    await render(results([loss(), loss({ count: 15, weeks_min: 1, weeks_max: 8, weeks: 6, low_pct: -4, median_pct: -3, high_pct: -2 })]))
    // The length with most results first: 1–8 weeks (15 clients).
    expect(text()).toContain('body.inWeeks(6)')
    await act(async () => { tab('coachSpace.results.lengthRange(9,16)').click() })
    expect(text()).toContain('body.inWeeks(12)')
  })
})
