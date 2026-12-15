// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  profile: { sex: 'male', height_cm: '180.0', birth_date: '1990-01-01' } as Record<string, unknown>,
  weights: [{ value: '90.0', measured_on: '2026-12-10' }] as { value: string; measured_on: string }[],
  targets: [] as unknown[],
  goals: [] as unknown[],
}))

vi.mock('../../lib/auth', () => ({ useAuth: () => ({ me: { id: 'u1', profile: state.profile } }) }))
vi.mock('./api', () => ({
  useMeasurements: (kind: string) => ({ data: kind === 'weight' ? state.weights : [], isLoading: false }),
  useGoals: () => ({ data: state.goals }),
}))
vi.mock('../target/api', () => ({ useTargets: () => ({ data: state.targets, isLoading: false }) }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, o?: Record<string, unknown>) => (o ? `${key}(${Object.values(o).join(',')})` : key), i18n: { language: 'sr' } }),
}))

const { BodyViewPage } = await import('./BodyViewPage')

let root: Root
let host: HTMLDivElement
const text = () => host.textContent ?? ''
const button = (label: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === label)!

async function render() {
  root = createRoot(host)
  await act(async () => { root.render(<MemoryRouter><BodyViewPage /></MemoryRouter>) })
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  localStorage.clear()
  state.profile = { sex: 'male', height_cm: '180.0', birth_date: '1990-01-01' }
  state.weights = [{ value: '90.0', measured_on: '2026-12-10' }]
  state.targets = []
  state.goals = []
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('the body outline', () => {
  it('shows nothing of the body until the person asks, and can be turned off again', async () => {
    await render()
    expect(host.querySelector('svg[viewBox="0 0 100 220"]')).toBeNull()
    expect(text()).toContain('body.introTitle')
    await act(async () => { button('body.show').click() })
    expect(host.querySelectorAll('svg[viewBox="0 0 100 220"]').length).toBeGreaterThan(0)
    expect(localStorage.getItem('pomak.silhouette.u1')).toBe('on')
    await act(async () => { button('body.hide').click() })
    expect(localStorage.getItem('pomak.silhouette.u1')).toBeNull()
  })

  it('says what is missing instead of guessing', async () => {
    localStorage.setItem('pomak.silhouette.u1', 'on')
    state.profile = { sex: '', height_cm: null, birth_date: null }
    await render()
    expect(text()).toContain('body.missing_sex')
    expect(text()).toContain('body.missing_height')
    expect(host.querySelector('svg[viewBox="0 0 100 220"]')).toBeNull()
  })

  it('follows the coach’s nutrition plan as a range', async () => {
    localStorage.setItem('pomak.silhouette.u1', 'on')
    state.targets = [{ valid_from: '2026-01-01', mode: 'coach', kcal: 2300, explanation: { tdee: 2850 } }]
    await render()
    expect(text()).toContain('body.source_coach')
    // 12 weeks by default: 550 kcal a day under (≈0,5 kg a week) gives a range, not one number.
    expect(text()).toMatch(/body\.range\(\d+,\d kg,\d+,\d kg\)/)
  })

  it('without a target or goal: no projection, and the way to set a goal', async () => {
    localStorage.setItem('pomak.silhouette.u1', 'on')
    await render()
    expect(text()).toContain('body.noDirection')
    expect(text()).toContain('body.setGoal')
  })

  it('the goal view shows the goal weight', async () => {
    localStorage.setItem('pomak.silhouette.u1', 'on')
    state.goals = [{ kind: 'weight', status: 'active', target_value: '82.00' }]
    await render()
    await act(async () => { button('body.goal').click() })
    expect(text()).toContain('82 kg')
  })
})
