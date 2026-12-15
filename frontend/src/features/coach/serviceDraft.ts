import {
  asksDuration, asksSessions, categoryDefaults, parsePriceInput,
  type BillingPeriod, type CoachService, type Currency, type PriceType, type ServiceCategory,
} from './pricing'
import type { ServiceInput } from './servicesApi'

/** Mirrors CoachService.MAX_PER_COACH on the server. */
export const MAX_SERVICES = 30

/** A service while the coach edits it: fields as typed. */
export type Draft = {
  category: ServiceCategory
  name: string
  description: string
  price_type: PriceType
  price: string
  currency: Currency
  billing_period: BillingPeriod
  duration: string
  sessions: string
  free_consultation: boolean
  visible: boolean
  intro_offer: string
  /** ISO date or '' for no end. */
  intro_offer_until: string
}

export function newDraft(category: ServiceCategory = 'individual'): Draft {
  const d = categoryDefaults(category)
  return {
    category, name: '', description: '', price_type: 'fixed', price: '', currency: 'RSD', billing_period: d.billing_period,
    duration: d.duration_minutes ? String(d.duration_minutes) : '', sessions: d.sessions_count ? String(d.sessions_count) : '',
    free_consultation: false, visible: true, intro_offer: '', intro_offer_until: '',
  }
}

export function toDraft(s: CoachService): Draft {
  return {
    category: s.category, name: s.name, description: s.description, price_type: s.price_type,
    price: s.price === null ? '' : String(Number(s.price)).replace('.', ','), currency: s.currency, billing_period: s.billing_period,
    duration: s.duration_minutes ? String(s.duration_minutes) : '', sessions: s.sessions_count ? String(s.sessions_count) : '',
    free_consultation: s.free_consultation, visible: s.visible ?? true,
    intro_offer: s.intro_offer ?? '', intro_offer_until: s.intro_offer_until ?? '',
  }
}

/** The draft as the server expects it, or the first problem to show (a translation key). */
export function draftToInput(d: Draft): { input: ServiceInput } | { error: string } {
  if (!d.name.trim()) return { error: 'coachSpace.pricing.errors.name' }
  const priced = d.price_type !== 'on_request'
  const price = priced ? parsePriceInput(d.price) : null
  if (priced && (price === null || Number(price) <= 0)) return { error: 'coachSpace.pricing.errors.price' }
  const duration = asksDuration(d.category, d.billing_period) && d.duration.trim() ? Number(d.duration) : null
  if (duration !== null && !(Number.isInteger(duration) && duration >= 5 && duration <= 600)) return { error: 'coachSpace.pricing.errors.duration' }
  const sessions = asksSessions(d.category, d.billing_period) && d.sessions.trim() ? Number(d.sessions) : null
  const needsSessions = d.category === 'package' || d.billing_period === 'per_package'
  if (needsSessions && sessions === null) return { error: 'coachSpace.pricing.errors.sessions' }
  if (sessions !== null && !(Number.isInteger(sessions) && sessions >= (d.category === 'package' ? 2 : 1) && sessions <= 500)) {
    return { error: 'coachSpace.pricing.errors.sessions' }
  }
  const offer = d.intro_offer.trim()
  if (offer.length > 60) return { error: 'coachSpace.pricing.errors.introOffer' }
  if (d.intro_offer_until && !offer) return { error: 'coachSpace.pricing.errors.introOffer' }
  return {
    input: {
      category: d.category, name: d.name.trim(), description: d.description.trim(), price_type: d.price_type, price,
      currency: d.currency, billing_period: d.billing_period, duration_minutes: duration, sessions_count: sessions,
      free_consultation: d.free_consultation, visible: d.visible,
      intro_offer: offer, intro_offer_until: offer && d.intro_offer_until ? d.intro_offer_until : null,
    },
  }
}
