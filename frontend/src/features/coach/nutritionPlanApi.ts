import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import i18n from '../../i18n'
import { api, type ScopedRequestConfig } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { tokens } from '../../lib/tokens'
import type { ClientPlan, NutritionTemplate, WeeklyInput } from './weeklyNutrition'

/** Requests of this account only: an answer that arrives after signing out is dropped. */
function useScope() {
  const ownerId = useAuth().me?.id ?? ''
  const session = tokens.session()
  const config: ScopedRequestConfig = { __pomakScope: { ownerId, session } }
  return { id: [ownerId, session.id, i18n.language], config }
}

export function useClientNutritionPlan(clientId: string) {
  const { id, config } = useScope()
  const key = ['coach-client-nutrition-plan', clientId, ...id]
  const query = useQuery({
    queryKey: key, queryFn: async () => (await api.get<ClientPlan>(`/coach/clients/${clientId}/nutrition-plan/`, config)).data,
    // A consent change by the client shows up while the plan stays open.
    retry: false, refetchInterval: 30_000,
  })
  return { key, query }
}

/** Sends the plan; it takes the place of the one the client has. */
export function useSendNutritionPlan(clientId: string) {
  const qc = useQueryClient()
  const { id, config } = useScope()
  return useMutation({
    networkMode: 'always',
    mutationFn: async (body: { connection_id: string; items: WeeklyInput[]; expected_revision: string | null; request_id: string }) =>
      (await api.put<ClientPlan>(`/coach/clients/${clientId}/nutrition-plan/`, body, config)).data,
    onSuccess: (data) => qc.setQueryData(['coach-client-nutrition-plan', clientId, ...id], data),
    onError: () => { void qc.invalidateQueries({ queryKey: ['coach-client-nutrition-plan', clientId] }) },
  })
}

export function useNutritionTemplates() {
  const { id, config } = useScope()
  return useQuery({ queryKey: ['coach-nutrition-templates', ...id], queryFn: async () => (await api.get<NutritionTemplate[]>('/coach/nutrition-templates/', config)).data, retry: false })
}

export function useEditNutritionTemplates() {
  const qc = useQueryClient()
  const { config } = useScope()
  return useMutation({
    networkMode: 'always',
    mutationFn: async (change: { kind: 'create' | 'replace'; id: string; name: string; items: WeeklyInput[] } | { kind: 'delete'; id: string }) => {
      const url = `/coach/nutrition-templates/${change.id}/`
      if (change.kind === 'delete') { await api.delete(url, config); return null }
      const { kind, id, name, items } = change
      return (kind === 'create'
        ? await api.post<NutritionTemplate>('/coach/nutrition-templates/', { id, name, items }, config)
        : await api.put<NutritionTemplate>(url, { name, items }, config)).data
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['coach-nutrition-templates'] }),
  })
}
