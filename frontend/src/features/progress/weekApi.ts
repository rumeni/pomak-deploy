import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '../../lib/api'
import type { ServerAccess } from '../coach/access'
import type { Adherence } from '../coach/board'

export interface WeekCheckIn {
  energy: number | null
  progress: number | null
  nutrition: number | null
  satisfaction: number | null
  hardest: string
  notes: string
  // Questions added later (missing from older servers).
  week_rating?: number | null
  sleep?: number | null
  recovery?: number | null
  change_wish?: string
  updated_at?: string
  /** Own view only: saved for the current coach (otherwise a private note). */
  shared_with_coach?: boolean
}

/** The week in review: its facts and the athlete's check-in. Null parts are not shared (coach) or not there. */
export interface WeekReview {
  week_start: string
  week_end: string
  workouts: { count: number; target: number | null }
  training: { sessions: number; working_sets: number; volume_kg: string; avg_rpe: string | null }
  plan: { planned: number } | null
  weight: { latest: string; latest_date: string; previous: string | null; change: string | null } | null
  nutrition: { complete_days: number; avg_kcal: string | null; avg_protein_g: string | null; avg_target_kcal: string | null; days?: { date: string; status: string | null; entries: number }[] } | null
  readiness: { avg_score: number; checkins: number } | null
  shared: { measurements: boolean; nutrition: boolean; readiness: boolean }
  check_in: WeekCheckIn | null
  /** How the coach's plan went (null without a coach); from newer servers, like what follows. */
  adherence?: Adherence | null
  /** The same numbers of the week before. */
  previous?: {
    workouts: number
    training: WeekReview['training']
    nutrition: { complete_days: number; avg_kcal: string | null; avg_protein_g: string | null } | null
    readiness: { avg_score: number; checkins: number } | null
  } | null
  /** The coach looked at this week, and what was agreed for the next one. */
  feedback?: { reviewed_at: string; next_steps: string } | null
  /** Coach view only: the access it was read under. */
  access?: ServerAccess
}

const weekKey = (monday: string) => ['week-review', monday]

export function useWeekReview(monday: string) {
  return useQuery({
    queryKey: weekKey(monday),
    queryFn: async () => (await api.get<WeekReview>(`/progress/weeks/${monday}/review/`)).data,
  })
}

export function useSaveCheckIn(monday: string) {
  const qc = useQueryClient()
  return useMutation({
    networkMode: 'always',
    mutationFn: async (body: Omit<WeekCheckIn, 'updated_at' | 'shared_with_coach'> & { share_with: string | null }) =>
      (await api.put<WeekReview>(`/progress/weeks/${monday}/review/`, body)).data,
    onSuccess: (review) => qc.setQueryData(weekKey(monday), review),
  })
}

export function useClientWeek(clientId: string, monday: string) {
  return useQuery({
    queryKey: ['coach-client-week', clientId, monday],
    queryFn: async () => (await api.get<WeekReview>(`/coach/clients/${clientId}/weeks/${monday}/`)).data,
    retry: false,
    refetchInterval: 30_000,
  })
}
