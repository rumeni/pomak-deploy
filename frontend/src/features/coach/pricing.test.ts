import { describe, expect, it } from 'vitest'

import { categoryDefaults, formatPrice, groupServices, parsePriceInput, perSessionText, priceText, startingText, type CoachService } from './pricing'

const t = (key: string, o?: Record<string, unknown>) => (o ? `${key}(${Object.values(o).join(',')})` : key)
const service = (extra: Partial<CoachService>): CoachService => ({
  id: 's', category: 'individual', name: 'S', description: '', price_type: 'fixed', price: '2000.00', currency: 'RSD',
  billing_period: 'per_session', duration_minutes: 60, sessions_count: null, free_consultation: false, ...extra,
})

describe('the coach price list', () => {
  it('formats amounts the way people read them', () => {
    expect(formatPrice('2000.00', 'RSD', 'sr-Latn-RS')).toMatch(/^2\.000\sRSD$/)
    expect(formatPrice('49.90', 'EUR', 'sr-Latn-RS')).toMatch(/^49,90\s€$/)
    expect(formatPrice('15000', 'RSD', 'en-GB')).toMatch(/15,000/)
  })

  it('reads typed prices without mistaking thousands for decimals', () => {
    expect(parsePriceInput('2000')).toBe('2000')
    expect(parsePriceInput('2.000')).toBe('2000')
    expect(parsePriceInput('2 000')).toBe('2000')
    expect(parsePriceInput('1.250.000')).toBe('1250000')
    expect(parsePriceInput('49,90')).toBe('49.9')
    expect(parsePriceInput('49.90')).toBe('49.9')
    expect(parsePriceInput('1.250,50')).toBe('1250.5')
    for (const bad of ['', 'abc', '1,2,3', '12.345,6.7', '-5', '1.2345']) expect(parsePriceInput(bad)).toBeNull()
  })

  it('says the unit, "from" and "on request"', () => {
    expect(priceText(service({}), t, 'sr-Latn-RS')).toMatch(/^2\.000\sRSD coachSpace\.pricing\.unit_per_session$/)
    expect(priceText(service({ price_type: 'from' }), t, 'sr-Latn-RS')).toMatch(/^coachSpace\.pricing\.from\(2\.000\sRSD coachSpace\.pricing\.unit_per_session\)$/)
    expect(priceText(service({ price_type: 'on_request', price: null }), t, 'sr-Latn-RS')).toBe('coachSpace.pricing.onRequest')
  })

  it('a card shows the starting price, "on request", or nothing without a price list', () => {
    expect(startingText(null, t, 'sr-Latn-RS')).toBeNull()
    expect(startingText({ starting: null, on_request: true, free_consultation: false, services: 1 }, t, 'sr-Latn-RS')).toBe('coachSpace.pricing.onRequest')
    const card = startingText({ starting: { amount: '5000.00', currency: 'RSD', billing_period: 'monthly', sessions_count: null, from: true }, on_request: false, free_consultation: false, services: 2 }, t, 'sr-Latn-RS')
    expect(card).toMatch(/^coachSpace\.pricing\.from\(5\.000\sRSD coachSpace\.pricing\.unit_monthly\)$/)
  })

  it('a package shows its price per session', () => {
    const pack = service({ category: 'package', price: '15000.00', billing_period: 'per_package', sessions_count: 10 })
    expect(perSessionText(pack, t, 'sr-Latn-RS')).toMatch(/1\.500\sRSD/)
    expect(perSessionText(service({}), t, 'sr-Latn-RS')).toBeNull()
  })

  it('groups sessions, packages, monthly services and one-off plans, keeping the coach order', () => {
    const list = [
      service({ id: 'plan', category: 'training_plan', billing_period: 'one_time' }),
      service({ id: 'one' }),
      service({ id: 'month', category: 'online_coaching', billing_period: 'monthly' }),
      service({ id: 'pack', category: 'package', billing_period: 'per_package', sessions_count: 10 }),
      service({ id: 'two', category: 'group' }),
    ]
    expect(groupServices(list).map((g) => [g.group, g.items.map((s) => s.id)])).toEqual([
      ['sessions', ['one', 'two']], ['packages', ['pack']], ['recurring', ['month']], ['one_time', ['plan']],
    ])
  })

  it('a new package starts as ten sessions paid per package', () => {
    expect(categoryDefaults('package')).toEqual({ billing_period: 'per_package', duration_minutes: 60, sessions_count: 10 })
    expect(categoryDefaults('online_coaching').billing_period).toBe('monthly')
  })
})
