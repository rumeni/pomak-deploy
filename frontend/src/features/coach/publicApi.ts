import { useQuery } from '@tanstack/react-query'

import { api } from '../../lib/api'
import type { DirectoryCoach } from './directoryApi'
import type { CoachService } from './pricing'
import type { CoachResults } from './resultsApi'

export interface PublicReview {
  rating: number
  text: string
  created_at: string
  updated_at: string
  reply: string
  replied_at: string | null
  verified: boolean
}

export interface PublicCoachPage {
  coach: DirectoryCoach
  services: CoachService[]
  reviews: PublicReview[]
  results?: CoachResults
}

/** A listed coach's profile for someone without an account (a shared link). */
export function usePublicCoach(id: string | undefined, src?: string | null) {
  return useQuery({
    queryKey: ['public-coach', id],
    queryFn: async () => (await api.get<PublicCoachPage>(`/public/coaches/${id}/`, src ? { params: { src } } : undefined)).data,
    enabled: !!id,
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchInterval: 30_000,
  })
}

export interface CompareRow { coach: DirectoryCoach; services: CoachService[] }

export function useCompare(ids: string[], near?: { lat: number; lon: number } | null) {
  return useQuery({
    queryKey: ['coach-compare', ids, near ?? null],
    queryFn: async () => (await api.get<{ coaches: CompareRow[]; missing: number }>('/coach/compare/', {
      params: { ids: ids.join(','), ...(near ? { lat: near.lat, lon: near.lon } : {}) },
    })).data,
    enabled: ids.length >= 2,
  })
}
