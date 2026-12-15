/** The coach's price list: shapes and the pure rules for showing prices (no React, no requests). */

export type ServiceCategory = 'individual' | 'group' | 'package' | 'online_coaching' | 'training_plan' | 'nutrition_plan' | 'combo' | 'custom'
export type PriceType = 'fixed' | 'from' | 'on_request'
export type Currency = 'RSD' | 'EUR'
export type BillingPeriod = 'per_session' | 'one_time' | 'weekly' | 'monthly' | 'per_package'

export const CATEGORIES: ServiceCategory[] = ['individual', 'group', 'package', 'online_coaching', 'training_plan', 'nutrition_plan', 'combo', 'custom']
export const BILLING_PERIODS: BillingPeriod[] = ['per_session', 'per_package', 'weekly', 'monthly', 'one_time']

export interface CoachService {
  id: string
  category: ServiceCategory
  name: string
  description: string
  price_type: PriceType
  /** Decimal as text ("2000.00"); null when the price is on request. */
  price: string | null
  currency: Currency
  billing_period: BillingPeriod
  duration_minutes: number | null
  sessions_count: number | null
  free_consultation: boolean
  /** An introductory offer in the coach's words, while it runs ('' without one); absent from older servers. */
  intro_offer?: string
  /** Last day of the offer (ISO), or null when it has no end. */
  intro_offer_until?: string | null
  /** Only in the coach's own list. */
  visible?: boolean
  position?: number
  /** Only in the coach's own list: whether the offer still runs (an expired one stays to renew). */
  intro_offer_active?: boolean
}

/** The lowest price among services that compare: same category, billing period and currency. */
export interface ComparablePrice {
  category: ServiceCategory
  amount: string
  currency: Currency
  billing_period: BillingPeriod
  sessions_count: number | null
  from: boolean
}

/**
 * What a coach's card shows. `starting`: the group of the coach's first priced service (he decides
 * what leads), with its lowest amount; it names its category and unit. `prices`: every group, for
 * filters. `on_request`: no visible service shows an amount.
 */
export interface PricingSummary {
  starting: ComparablePrice | null
  prices?: ComparablePrice[]
  on_request: boolean
  free_consultation: boolean
  /** Some visible service has an introductory offer running. */
  intro_offer?: boolean
  services: number
}

type T = (key: string, options?: Record<string, unknown>) => string

/** "2.000 RSD", "49,90 €": whole amounts without decimals. */
export function formatPrice(amount: string | number, currency: Currency, locale: string): string {
  const value = typeof amount === 'number' ? amount : Number(amount)
  const whole = Number.isInteger(value)
  return new Intl.NumberFormat(locale, {
    style: 'currency', currency, currencyDisplay: currency === 'EUR' ? 'symbol' : 'code',
    minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2,
  }).format(value)
}

/** The unit next to a price: "/ trening", "/ mesečno", "jednokratno" ... */
export function unitText(billing: BillingPeriod, t: T): string {
  return t(`coachSpace.pricing.unit_${billing}`)
}

/** "2.000 RSD / trening", "od 5.000 RSD / mesečno", "Cena na upit". */
export function priceText(service: Pick<CoachService, 'price_type' | 'price' | 'currency' | 'billing_period'>, t: T, locale: string): string {
  if (service.price_type === 'on_request' || service.price === null) return t('coachSpace.pricing.onRequest')
  const amount = `${formatPrice(service.price, service.currency, locale)} ${unitText(service.billing_period, t)}`
  return service.price_type === 'from' ? t('coachSpace.pricing.from', { price: amount }) : amount
}

/** For a card: the price, "od 2.000 RSD / trening", or "Cena na upit"; null without a price list. */
export function startingText(pricing: PricingSummary | null | undefined, t: T, locale: string): string | null {
  if (!pricing) return null
  if (!pricing.starting) return pricing.on_request ? t('coachSpace.pricing.onRequest') : null
  return comparableText(pricing.starting, t, locale)
}

/** One comparable price: "2.500 RSD / trening" or "od 1.500 RSD / trening". */
export function comparableText(price: ComparablePrice, t: T, locale: string): string {
  const amount = `${formatPrice(price.amount, price.currency, locale)} ${unitText(price.billing_period, t)}`
  return price.from ? t('coachSpace.pricing.from', { price: amount }) : amount
}

/** Which prices compare: the same kind of service, billing unit and currency (no conversion). */
export function comparableKey(price: Pick<ComparablePrice, 'category' | 'billing_period' | 'currency'>): string {
  return `${price.category}|${price.billing_period}|${price.currency}`
}

/** Every comparable group any of these coaches offers, in a fixed order (kind, unit, currency). */
export function comparableGroups(lists: (ComparablePrice[] | undefined)[]): ComparablePrice[] {
  const groups = new Map<string, ComparablePrice>()
  for (const list of lists) for (const price of list ?? []) if (!groups.has(comparableKey(price))) groups.set(comparableKey(price), price)
  const rank = (p: ComparablePrice) => [CATEGORIES.indexOf(p.category), BILLING_PERIODS.indexOf(p.billing_period), p.currency === 'RSD' ? 0 : 1]
  return [...groups.values()].sort((a, b) => {
    const [x, y] = [rank(a), rank(b)]
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
  })
}

/** What the starting price is for ("Individualni trening"), or null when there is none. */
export function startingCategory(pricing: PricingSummary | null | undefined, t: T): string | null {
  return pricing?.starting ? t(`coachSpace.pricing.category_${pricing.starting.category}`) : null
}

/** For a map pin's list: "Individualni trening · od 2.000 RSD / trening". */
export function startingLabel(pricing: PricingSummary | null | undefined, t: T, locale: string): string | null {
  const price = startingText(pricing, t, locale)
  const category = startingCategory(pricing, t)
  return price && category ? `${category} · ${price}` : price
}

/**
 * A package's price per session: "1.500 RSD po treningu", or "od 1.500 RSD po treningu" when the
 * package has a starting price. Dinars round to whole amounts, euros to cents; none on request.
 */
export function perSessionText(service: CoachService, t: T, locale: string): string | null {
  if (service.price_type === 'on_request' || service.price === null) return null
  if (!service.sessions_count || service.sessions_count < 2 || service.billing_period !== 'per_package') return null
  const raw = Number(service.price) / service.sessions_count
  const each = service.currency === 'RSD' ? Math.round(raw) : Math.round(raw * 100) / 100
  const price = formatPrice(each, service.currency, locale)
  return t(service.price_type === 'from' ? 'coachSpace.pricing.perSessionFrom' : 'coachSpace.pricing.perSession', { price })
}

export type ServiceGroup = 'sessions' | 'packages' | 'recurring' | 'one_time'

/**
 * The profile's price list in groups that read differently: single sessions, packages, weekly or
 * monthly services, and one-off plans. Grouped by how it is paid; each keeps the coach's order.
 */
export function groupServices(services: CoachService[]): { group: ServiceGroup; items: CoachService[] }[] {
  const of = (s: CoachService): ServiceGroup =>
    s.billing_period === 'per_session' ? 'sessions'
      : s.billing_period === 'per_package' || s.category === 'package' ? 'packages'
      : s.billing_period === 'weekly' || s.billing_period === 'monthly' ? 'recurring'
      : 'one_time'
  const order: ServiceGroup[] = ['sessions', 'packages', 'recurring', 'one_time']
  return order
    .map((group) => ({ group, items: services.filter((s) => of(s) === group) }))
    .filter((g) => g.items.length > 0)
}

/** What a new service starts with for a category (the coach can change every field). */
export function categoryDefaults(category: ServiceCategory): { billing_period: BillingPeriod; duration_minutes: number | null; sessions_count: number | null } {
  switch (category) {
    case 'individual': return { billing_period: 'per_session', duration_minutes: 60, sessions_count: null }
    case 'group': return { billing_period: 'per_session', duration_minutes: 60, sessions_count: null }
    case 'package': return { billing_period: 'per_package', duration_minutes: 60, sessions_count: 10 }
    case 'online_coaching': return { billing_period: 'monthly', duration_minutes: null, sessions_count: null }
    case 'training_plan': return { billing_period: 'one_time', duration_minutes: null, sessions_count: null }
    case 'nutrition_plan': return { billing_period: 'one_time', duration_minutes: null, sessions_count: null }
    case 'combo': return { billing_period: 'monthly', duration_minutes: null, sessions_count: null }
    case 'custom': return { billing_period: 'one_time', duration_minutes: null, sessions_count: null }
  }
}

/** Whether the form asks for a session length / a number of sessions. */
export const asksDuration = (category: ServiceCategory, billing: BillingPeriod) =>
  ['individual', 'group', 'package', 'combo', 'custom'].includes(category) || billing === 'per_session'
export const asksSessions = (category: ServiceCategory, billing: BillingPeriod) =>
  category === 'package' || category === 'combo' || billing === 'per_package'

/**
 * A typed price: "2000", "2.000", "2 000", "1.250.000", "49,90", "49.90", "1.250,50".
 * A dot followed by groups of three digits is a thousands separator; a comma is always the decimal
 * point. Returns the amount as text with at most two decimals ("2000", "49.9"), or null if unclear.
 */
export function parsePriceInput(text: string): string | null {
  let s = text.trim().replace(/[\s' ]/g, '')
  if (!s) return null
  if (s.includes(',')) {
    // Whole part (digits, maybe with thousands dots), a comma, then one or two decimals.
    const [whole, decimals, ...rest] = s.split(',')
    if (rest.length || !/^\d{1,2}$/.test(decimals) || !/^(\d+|\d{1,3}(\.\d{3})+)$/.test(whole)) return null
    s = `${whole.replace(/\./g, '')}.${decimals}`
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, '')
  }
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null
  const value = Number(s)
  return Number.isFinite(value) ? String(value) : null
}
