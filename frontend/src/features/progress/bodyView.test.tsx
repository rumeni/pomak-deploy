// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Row = { value: string; measured_on: string }
const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10)
const state = vi.hoisted(() => ({
  profile: {} as Record<string, unknown>,
  lists: {} as Record<string, Row[]>,
  targets: [] as unknown[],
  goals: [] as unknown[],
  asked: [] as [string, boolean][],
  saved: [] as { kind: string; value: string }[],
  failing: '' as string,
  writes: [] as { id: string; kind: string; value: string; measured_on: string }[],
  failSave: false,
}))

vi.mock('../../lib/auth', () => ({ useAuth: () => ({ me: { id: 'u1', profile: state.profile } }) }))
vi.mock('../../lib/api', () => ({ api: {}, errorMessage: () => 'greška' }))
vi.mock('./api', () => ({
  useMeasurements: (kind: string, enabled = true) => {
    state.asked.push([kind, enabled])
    const failed = enabled && state.failing === kind
    return { data: enabled && !failed ? state.lists[kind] ?? [] : undefined, isLoading: false, isError: failed, error: failed ? new Error('500') : null, refetch: async () => {} }
  },
  useGoals: () => ({ data: state.goals }),
  useAddMeasurement: () => ({ mutateAsync: async (b: { id: string; kind: string; value: string; measured_on: string }) => {
    state.writes.push(b)
    if (state.failSave) { state.failSave = false; throw new Error('response lost') }
    state.saved.push({ kind: b.kind, value: b.value })
  } }),
}))
vi.mock('../target/api', () => ({ useTargets: () => ({ data: state.targets, isLoading: false }), normalizeGoal: (g: string) => g }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, o?: Record<string, unknown>) => (o ? `${key}(${Object.values(o).join(',')})` : key), i18n: { language: 'sr' } }),
}))

const { BodyViewPage } = await import('./BodyViewPage')

let root: Root | null = null
let host: HTMLDivElement
const text = () => host.textContent ?? ''
const outlines = () => host.querySelectorAll('svg[viewBox="0 0 100 220"]')
const button = (label: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === label)!

async function render() {
  root = createRoot(host)
  await act(async () => { root!.render(<MemoryRouter><BodyViewPage /></MemoryRouter>) })
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  localStorage.clear()
  state.profile = { sex: 'male', height_cm: '180.0', birth_date: '1990-01-01', training_experience: 'intermediate' }
  state.lists = {
    weight: [{ value: '88.0', measured_on: day(0) }, { value: '89.0', measured_on: day(14) }, { value: '90.0', measured_on: day(28) }],
    waist: [{ value: '92', measured_on: day(28) }],
    neck: [{ value: '40', measured_on: day(28) }],
  }
  state.targets = []
  state.goals = []
  state.asked = []
  state.saved = []
  state.failing = ''
  state.writes = []
  state.failSave = false
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  if (root) act(() => root!.unmount())
  root = null
  host.remove()
})

describe('how you look', () => {
  it('asks the server nothing before the person opts in', async () => {
    await render()
    expect(state.asked.length).toBeGreaterThan(0)
    expect(state.asked.every(([, enabled]) => !enabled)).toBe(true)
    expect(outlines()).toHaveLength(0)
    await act(async () => { button('body.show').click() })
    expect(state.asked.some(([, enabled]) => enabled)).toBe(true)
    expect(outlines().length).toBeGreaterThan(0)
  })

  it('asks for the neck (and hips for women) before drawing, and saves them', async () => {
    localStorage.setItem('pomak.silhouette.u1', 'on')
    state.profile = { ...state.profile, sex: 'female' }
    delete state.lists.neck
    await render()
    expect(text()).toContain('body.measureTitle')
    expect(text()).toContain('body.measure_hips')
    expect(text()).toContain('body.measure_neck')
    const inputs = host.querySelectorAll('input')
    const set = (el: HTMLInputElement, v: string) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) }
    await act(async () => { set(inputs[0] as HTMLInputElement, '100'); set(inputs[1] as HTMLInputElement, '33') })
    await act(async () => { button('body.measureSave').click() })
    expect(state.saved).toEqual([{ kind: 'hips', value: '100' }, { kind: 'neck', value: '33' }])
  })

  it('reuses the measurement ID and date when a save response is lost', async () => {
    localStorage.setItem('pomak.silhouette.u1', 'on')
    delete state.lists.neck
    state.failSave = true
    await render()
    const input = host.querySelector('input') as HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '33')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => { button('body.measureSave').click() })
    expect(text()).toContain('greška')
    await act(async () => { button('body.measureSave').click() })
    expect(state.writes).toHaveLength(2)
    expect(state.writes[0].kind).toBe('neck')
    expect(state.writes[1]).toEqual(state.writes[0])
  })

  it('shows body fat by the Navy method, and how the body changed', async () => {
    localStorage.setItem('pomak.silhouette.u1', 'on')
    await render()
    expect(text()).toContain('body.methodNavy')
    expect(host.querySelector('input[type="range"]')).not.toBeNull()
    expect(text()).toContain('body.changedBy(−2 kg)')
  })

  it('with too few weighings no forecast, only "if you follow the coach’s plan"', async () => {
    localStorage.setItem('pomak.silhouette.u1', 'on')
    state.targets = [{ valid_from: '2026-01-01', mode: 'coach', kcal: 2300, explanation: { tdee: 2850 }, inputs: { goal: 'fat_loss' } }]
    await render()
    await act(async () => { button('body.tab_ahead').click() })
    expect(text()).toContain('body.basis_coach')
    expect(text()).toContain('body.trendNeeds')
    expect(text()).toMatch(/body\.about\(\d+(,\d)? kg\)/)
    expect(text()).not.toContain('body.range')
  })

  it('with enough weighings, a range from the person’s own trend', async () => {
    localStorage.setItem('pomak.silhouette.u1', 'on')
    state.lists.weight = [0, 7, 14, 21, 28].map((d, i) => ({ value: String(88 + i * 0.5 + (i % 2 ? 0.2 : -0.1)), measured_on: day(d) }))
    await render()
    await act(async () => { button('body.tab_ahead').click() })
    expect(text()).toContain('body.basis_trend(28,')
    expect(text()).toMatch(/body\.range\(\d+(,\d)? kg,\d+(,\d)? kg\)/)
  })

  it('says what is missing in the profile instead of guessing', async () => {
    localStorage.setItem('pomak.silhouette.u1', 'on')
    state.profile = { sex: '', height_cm: null }
    await render()
    expect(text()).toContain('body.missing_sex')
    expect(outlines()).toHaveLength(0)
  })

  it('a failed request offers a retry, never the form asking again for existing data', async () => {
    localStorage.setItem('pomak.silhouette.u1', 'on')
    state.failing = 'neck'
    await render()
    expect(text()).toContain('common.retry')
    expect(text()).not.toContain('body.measureTitle')
  })

  it('a measurement dated in the future does not count as today’s', async () => {
    localStorage.setItem('pomak.silhouette.u1', 'on')
    state.lists.neck = [{ value: '40', measured_on: new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10) }]
    await render()
    expect(text()).toContain('body.measure_neck')
  })

  it('tells where the measurements are stored before saving them', async () => {
    localStorage.setItem('pomak.silhouette.u1', 'on')
    delete state.lists.neck
    await render()
    expect(text()).toContain('body.measureStored')
  })

  it('history does not borrow a tape measurement from another day', async () => {
    localStorage.setItem('pomak.silhouette.u1', 'on')
    // Neck and waist measured 28 days ago only: today's body uses them, but a day in between is "~".
    await render()
    const slider = host.querySelector('input[type="range"]') as HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(slider, '1')
      slider.dispatchEvent(new Event('input', { bubbles: true }))
      slider.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(text()).toContain('body.estimatedThen')
  })

  it('with no trend and no target, leads to what enables a forecast: a calorie target', async () => {
    localStorage.setItem('pomak.silhouette.u1', 'on')
    state.goals = [{ kind: 'weight', status: 'active', target_value: '80' }]
    await render()
    await act(async () => { button('body.tab_ahead').click() })
    const link = [...host.querySelectorAll('a')].find((a) => a.textContent === 'body.setTarget')!
    expect(link.getAttribute('href')).toBe('/ishrana/cilj/novi')
  })
})
