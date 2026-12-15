import type { Specialty } from './api'
import type { DirectoryFilters } from './directoryApi'
import { NO_ADVANCED, type AdvancedFilters } from './filterModel'

/** "Pomozi mi da izaberem": three answers, turned into the directory's existing filters. */
export const MATCH_GOALS: Specialty[] = ['weight_loss', 'hypertrophy', 'strength', 'general_fitness', 'beginners', 'injury_recovery']
export type MatchMode = 'in_person' | 'online' | ''

/** Budget per session for training in person, per month for online coaching (RSD). */
export const BUDGETS: Record<'in_person' | 'online', number[]> = { in_person: [1500, 2500, 4000], online: [5000, 10000, 20000] }

/** The training a budget is about: the price must be of one of these, not of any service. */
const BUDGET_SERVICES: Record<'in_person' | 'online', string> = { in_person: 'individual,group', online: 'online_coaching' }

export interface MatchAnswers {
  goal: Specialty | ''
  mode: MatchMode
  /** RSD, or null for "doesn't matter". */
  budget: number | null
}

export const NO_ANSWERS: MatchAnswers = { goal: '', mode: '', budget: null }

/**
 * The filters for these answers: only coaches taking clients; nearest first for training in
 * person; a price limit within one unit (per session in person, monthly online), never mixing.
 */
export function matchFilters(answers: MatchAnswers): { filters: Pick<DirectoryFilters, 'mode' | 'specialty' | 'sort'>; advanced: AdvancedFilters } {
  const unit = answers.mode === 'online' ? 'monthly' : 'per_session'
  const priced = answers.budget !== null && answers.mode !== ''
  return {
    filters: { mode: answers.mode, specialty: answers.goal, sort: answers.mode === 'in_person' ? 'distance' : 'recommended' },
    advanced: {
      ...NO_ADVANCED,
      accepting: '1',
      ...(priced ? {
        price_unit: unit, currency: 'RSD', price_max: String(answers.budget),
        service: BUDGET_SERVICES[answers.mode as 'in_person' | 'online'],
      } : {}),
    },
  }
}

/**
 * Whether the list still shows what the answers asked for. Any manual change of the search,
 * the way of training, the specialty, the order or the advanced filters ends the match.
 */
export function matchApplies(answers: MatchAnswers, filters: Pick<DirectoryFilters, 'mode' | 'specialty' | 'sort' | 'q'>, advanced: AdvancedFilters): boolean {
  const expected = matchFilters(answers)
  if (filters.q || filters.mode !== expected.filters.mode || filters.specialty !== expected.filters.specialty || filters.sort !== expected.filters.sort) return false
  return (Object.keys(NO_ADVANCED) as (keyof AdvancedFilters)[]).every((key) => (advanced[key] ?? '') === (expected.advanced[key] ?? ''))
}
