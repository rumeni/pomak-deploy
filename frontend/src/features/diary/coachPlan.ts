import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import i18n from '../../i18n'
import { api, type ScopedRequestConfig } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { tokens } from '../../lib/tokens'
import type { WeeklyItem } from '../coach/weeklyNutrition'

export interface CoachPlan {
  /** He has a coach: his own plan cannot be changed until the collaboration ends. */
  connected: boolean
  /** The client lets the coach send one. */
  allowed: boolean
  coach_name: string | null
  plan: { revision: string | null; updated_at: string | null; new: boolean; items: WeeklyItem[] } | null
}

const NO_COACH: CoachPlan = { connected: false, allowed: false, coach_name: null, plan: null }

/** The nutrition plan from the coach; it is shown instead of one's own. */
export function useCoachPlan() {
  const qc = useQueryClient()
  const { me } = useAuth()
  const scope = { ownerId: me?.id ?? '', session: tokens.session() }
  const config: ScopedRequestConfig = { __pomakScope: scope }
  const queryKey = ['my-coach-plan', me?.id, scope.session.id, i18n.language]
  const read = async (timeout?: number) => (await api.get<CoachPlan>('/coach/nutrition-plan/', { ...config, timeout })).data || NO_COACH
  const query = useQuery({ queryKey, queryFn: () => read(), enabled: !!me && !me.profile.is_coach, retry: false, staleTime: 0, refetchInterval: 30_000 })
  return {
    data: query.data,
    isLoading: query.isLoading,
    /** Reads it again before something is done with it; not for long when there is no internet. */
    fresh: async () => { const data = await read(5000); qc.setQueryData(queryKey, data); return data },
  }
}

/** The plan was opened, or the message about it closed: it is not new any more. */
export function usePlanSeen() {
  const qc = useQueryClient()
  return useMutation({
    meta: { silent: true },
    mutationFn: async (revision: string) => api.post('/coach/nutrition-plan/seen/', { revision }),
    onMutate: (revision) => {
      qc.setQueriesData<CoachPlan>({ queryKey: ['my-coach-plan'] }, (old) => (
        old?.plan?.revision === revision ? { ...old, plan: { ...old.plan, new: false } } : old))
    },
  })
}
