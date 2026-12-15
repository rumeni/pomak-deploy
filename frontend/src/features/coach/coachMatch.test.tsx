// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, o?: Record<string, unknown>) => (o ? `${key}(${Object.values(o).join(',')})` : key), i18n: { language: 'sr' } }),
}))

const { CoachMatchSheet } = await import('./CoachMatchSheet')
const { matchApplies, matchFilters, NO_ANSWERS } = await import('./matchModel')

describe('answers become the existing filters', () => {
  it('in person: nearest first, a price per session, only coaches taking clients', () => {
    const { filters, advanced } = matchFilters({ goal: 'weight_loss', mode: 'in_person', budget: 2500 })
    expect(filters).toEqual({ mode: 'in_person', specialty: 'weight_loss', sort: 'distance' })
    expect([advanced.accepting, advanced.price_unit, advanced.currency, advanced.price_max]).toEqual(['1', 'per_session', 'RSD', '2500'])
    // The budget is about training sessions, not any service the coach offers.
    expect(advanced.service).toBe('individual,group')
  })

  it('online: a monthly price; never mixing units', () => {
    const { filters, advanced } = matchFilters({ goal: '', mode: 'online', budget: 10000 })
    expect(filters.sort).toBe('recommended')
    expect([advanced.price_unit, advanced.price_max, advanced.service]).toEqual(['monthly', '10000', 'online_coaching'])
  })

  it('"either" has no common unit, so no price limit', () => {
    const { advanced } = matchFilters({ goal: 'strength', mode: '', budget: 2500 })
    expect([advanced.price_unit, advanced.price_max, advanced.accepting, advanced.service]).toEqual(['', '', '1', ''])
    expect(matchFilters(NO_ANSWERS).filters).toEqual({ mode: '', specialty: '', sort: 'recommended' })
  })
})

let root: Root | null = null
let host: HTMLDivElement
const click = async (label: string) => {
  const b = [...host.querySelectorAll('button')].find((x) => x.textContent === label || x.textContent?.startsWith(label))
  if (!b) throw new Error(`no button ${label}`)
  await act(async () => { b.click() })
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  if (root) act(() => root!.unmount())
  root = null
  host.remove()
})

describe('the match ends with any manual change', () => {
  const answers = { goal: 'weight_loss', mode: 'online', budget: 5000 } as const
  const applied = () => { const m = matchFilters(answers); return { filters: { ...m.filters, q: '' }, advanced: m.advanced } }

  it('holds while the filters are what the answers set', () => {
    const { filters, advanced } = applied()
    expect(matchApplies(answers, filters, advanced)).toBe(true)
  })

  it('a changed specialty, way of training, order, search or budget ends it', () => {
    const { filters, advanced } = applied()
    expect(matchApplies(answers, { ...filters, specialty: 'strength' }, advanced)).toBe(false)
    expect(matchApplies(answers, { ...filters, mode: 'in_person' }, advanced)).toBe(false)
    expect(matchApplies(answers, { ...filters, sort: 'rating' }, advanced)).toBe(false)
    expect(matchApplies(answers, { ...filters, q: 'Ana' }, advanced)).toBe(false)
    expect(matchApplies(answers, filters, { ...advanced, price_max: '' })).toBe(false)
    expect(matchApplies(answers, filters, { ...advanced, accepting: '' })).toBe(false)
  })
})

describe('the three questions', () => {
  async function open(onDone = vi.fn()) {
    root = createRoot(host)
    await act(async () => { root!.render(<CoachMatchSheet onDone={onDone} onClose={() => {}} />) })
    return onDone
  }

  it('asks one at a time and hands over the answers', async () => {
    const done = await open()
    expect(host.textContent).toContain('coachSpace.match.q_goal')
    await click('coachSpace.specialty.weight_loss')
    expect(host.textContent).toContain('coachSpace.match.q_mode')
    await click('coachSpace.match.mode_online')
    expect(host.textContent).toContain('coachSpace.match.budgetMonthly')
    await click('coachSpace.match.budgetMonthly(10')
    expect(done).toHaveBeenCalledWith({ goal: 'weight_loss', mode: 'online', budget: 10000 })
  })

  it('"either" skips the budget question', async () => {
    const done = await open()
    await click('coachSpace.match.anyGoal')
    await click('coachSpace.match.mode_any')
    expect(done).toHaveBeenCalledWith({ goal: '', mode: '', budget: null })
  })

  it('can go back a question', async () => {
    await open()
    await click('coachSpace.specialty.strength')
    await click('common.back')
    expect(host.textContent).toContain('coachSpace.match.q_goal')
  })
})
