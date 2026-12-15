import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '../../lib/api'
import type { CoachService } from './pricing'

/** A service as the editor sends it (the server sets the place in the list). */
export type ServiceInput = Omit<CoachService, 'id' | 'position' | 'intro_offer_active'> & { id?: string }

const MY_SERVICES = ['coach-services']

/** The coach's own price list, hidden services included. */
export function useMyServices(enabled = true) {
  return useQuery({
    queryKey: MY_SERVICES,
    queryFn: async () => (await api.get<CoachService[]>('/coach/services/')).data,
    enabled,
  })
}

function useServiceMutation<V>(run: (value: V) => Promise<unknown>) {
  const qc = useQueryClient()
  return useMutation({
    networkMode: 'always',
    mutationFn: run,
    // The coach's own list, and every directory card or profile that shows his prices.
    onSettled: () => Promise.all([
      qc.invalidateQueries({ queryKey: MY_SERVICES }),
      qc.invalidateQueries({ queryKey: ['coach-directory'] }),
    ]),
  })
}

export function useSaveService() {
  return useServiceMutation(async ({ id, isNew, body }: { id: string; isNew: boolean; body: ServiceInput }) =>
    isNew
      ? (await api.post<CoachService>('/coach/services/', { ...body, id })).data
      : (await api.put<CoachService>(`/coach/services/${id}/`, body)).data)
}

export function useDeleteService() {
  return useServiceMutation(async (id: string) => api.delete(`/coach/services/${id}/`))
}

export function useOrderServices() {
  const qc = useQueryClient()
  return useMutation({
    networkMode: 'always',
    mutationFn: async (ids: string[]) => (await api.put<CoachService[]>('/coach/services/order/', { ids })).data,
    // Moving a row shows at once; the server's answer then confirms it (or the list reloads).
    onMutate: (ids) => {
      const before = qc.getQueryData<CoachService[]>(MY_SERVICES)
      if (before) qc.setQueryData(MY_SERVICES, ids.map((id) => before.find((s) => s.id === id)).filter(Boolean))
      return { before }
    },
    // Refused (e.g. the list changed on another device): put the rows back, then load the real list.
    onError: (_error, _ids, context) => {
      if (context?.before) qc.setQueryData(MY_SERVICES, context.before)
      return qc.invalidateQueries({ queryKey: MY_SERVICES })
    },
    onSuccess: (list) => qc.setQueryData(MY_SERVICES, list),
    onSettled: () => qc.invalidateQueries({ queryKey: ['coach-directory'] }),
  })
}
