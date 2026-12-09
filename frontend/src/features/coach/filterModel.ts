import type { DirectoryFilters } from './directoryApi'
import { parsePriceInput } from './pricing'

/** The advanced filters, kept off the main screen until asked for. */
export type AdvancedFilters = Pick<DirectoryFilters, 'service' | 'price_unit' | 'currency' | 'price_min' | 'price_max' | 'free_consultation' | 'accepting' | 'favorites'>
  & { priceSort: '' | 'price_asc' | 'price_desc' }

export const NO_ADVANCED: AdvancedFilters = {
  service: '', price_unit: '', currency: 'RSD', price_min: '', price_max: '', free_consultation: '', accepting: '', favorites: '', priceSort: '',
}

/** How many advanced filters are on (for the badge on the "Filters" button). */
export function activeCount(f: AdvancedFilters): number {
  return [f.service, f.price_unit, f.free_consultation, f.accepting, f.favorites].filter(Boolean).length
}

/** The query the server takes: prices only with a unit, and as plain amounts ("2.000" → "2000"). */
export function advancedQuery(f: AdvancedFilters): Partial<DirectoryFilters> {
  const priced = !!f.price_unit
  return {
    service: f.service || undefined,
    price_unit: f.price_unit || undefined,
    currency: priced ? f.currency : undefined,
    price_min: priced ? parsePriceInput(f.price_min ?? '') ?? undefined : undefined,
    price_max: priced ? parsePriceInput(f.price_max ?? '') ?? undefined : undefined,
    free_consultation: f.free_consultation || undefined,
    accepting: f.accepting || undefined,
    favorites: f.favorites || undefined,
  }
}
