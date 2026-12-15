import { useQuery } from '@tanstack/react-query'

import { api } from '../../lib/api'

export type StatKind = 'view' | 'favorite' | 'compare' | 'request' | 'accepted'
export type StatSource = 'list' | 'map' | 'favorites' | 'compare' | 'link' | 'qr' | 'other'
export type StatPeriod = 7 | 30

export interface CoachStats {
  days: StatPeriod
  from: string
  to: string
  totals: Record<StatKind, number>
  previous: Record<StatKind, number>
  sources: { source: StatSource; count: number }[]
  views_by_day: { date: string; count: number }[]
}

/** The coach's own profile statistics: daily totals only, never who. */
export function useCoachStats(days: StatPeriod, enabled = true) {
  return useQuery({
    queryKey: ['coach-stats', days],
    queryFn: async () => (await api.get<CoachStats>('/coach/stats/', { params: { days } })).data,
    enabled,
    staleTime: 60_000,
  })
}

/** "+3", "−2" or null when nothing changed against the period before. */
export function changeLabel(now: number, before: number): string | null {
  const diff = now - before
  if (!diff) return null
  return diff > 0 ? `+${diff}` : `−${Math.abs(diff)}`
}
