// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { CoachResults } from './resultsApi'

const state = vi.hoisted(() => ({
  profile: { sex: 'female', height_cm: '168.0' } as Record<string, unknown>,
  weights: [{ value: '72.0' }] as { value: string }[],
  waist: [] as { value: string }[],
  asked: [] as string[],
}))
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ me: { id: 'u1', profile: state.profile } }) }))
vi.mock('../progress/api', () => ({ useMeasurements: (kind: string) => { state.asked.push(kind); return { data: kind === 'weight' ? state.weights : kind === 'waist' ? state.waist : [] } } }))
vi.mock('../../lib/api', () => ({ api: {}, errorMessage: () => '' }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, o?: Record<string, unknown>) => (o ? `${key}(${Object.values(o).join(',')})` : key), i18n: { language: 'sr' } }),
}))

const { CoachProjection } = await import('./CoachProjection')

let root: Root
let host: HTMLDivElement
const text = () => host.textContent ?? ''
const outlines = () => host.querySelectorAll('svg[viewBox="0 0 100 220"]')
const withSummary: CoachResults = { items: [], summary: { count: 6, change: '-4.5', unit: 'kg', weeks: 10 } }

async function render(results?: CoachResults) {
  root = createRoot(host)
  await act(async () => { root.render(<MemoryRouter><CoachProjection coachName="Ana" results={results} /></MemoryRouter>) })
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  localStorage.clear()
  state.profile = { sex: 'female', height_cm: '168.0' }
  state.weights = [{ value: '72.0' }]
  state.waist = []
  state.asked = []
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('how it could look working with this coach', () => {
  it('asks first; nothing of the body before that', async () => {
    await render(withSummary)
    expect(outlines()).toHaveLength(0)
    const show = [...host.querySelectorAll('button')].find((b) => b.textContent === 'coachSpace.projection.show')!
    await act(async () => { show.click() })
    expect(outlines()).toHaveLength(2)
  })

  it('uses the real average of the coach’s clients, as a range', async () => {
    localStorage.setItem('pomak.silhouette.u1', 'on')
    await render(withSummary)
    // 4,5 kg in 10 weeks: 0,45 kg a week; 12 weeks by default, a range around 66,6–68,8 kg.
    expect(text()).toMatch(/body\.range\(66,\d kg,68,\d kg\)/)
    expect(text()).toContain('coachSpace.projection.basis(6,−4,5 kg,10)')
  })

  it('without enough results, no projection at all', async () => {
    localStorage.setItem('pomak.silhouette.u1', 'on')
    await render({ items: [], summary: null })
    expect(outlines()).toHaveLength(1)  // only the viewer's own outline now
    expect(text()).toContain('coachSpace.projection.notEnough')
    expect(text()).not.toContain('body.range')
  })

  it('without the viewer’s own data, says what is needed', async () => {
    localStorage.setItem('pomak.silhouette.u1', 'on')
    state.profile = { sex: '', height_cm: null }
    await render(withSummary)
    expect(text()).toContain('coachSpace.projection.missing')
    expect(outlines()).toHaveLength(0)
  })

  it('draws the same body as the body screen, measured circumferences included', async () => {
    localStorage.setItem('pomak.silhouette.u1', 'on')
    await render(withSummary)
    const plain = host.querySelector('svg[viewBox="0 0 100 220"] path:nth-of-type(3)')!.getAttribute('d')
    act(() => root.unmount())
    state.waist = [{ value: '95.0' }]
    await render(withSummary)
    const measured = host.querySelector('svg[viewBox="0 0 100 220"] path:nth-of-type(3)')!.getAttribute('d')
    expect(state.asked).toEqual(expect.arrayContaining(['weight', 'waist', 'hips', 'chest']))
    expect(measured).not.toBe(plain)
  })

  it('a faster average than is safe is slowed to 1 % of body weight a week', async () => {
    localStorage.setItem('pomak.silhouette.u1', 'on')
    await render({ items: [], summary: { count: 5, change: '-20', unit: 'kg', weeks: 4 } })
    // 0,72 kg a week at most: 12 weeks gives at least about 62,5 kg, never 12 kg off.
    const match = /body\.range\((\d+),(\d) kg,/.exec(text())!
    expect(Number(`${match[1]}.${match[2]}`)).toBeGreaterThan(62)
  })
})
