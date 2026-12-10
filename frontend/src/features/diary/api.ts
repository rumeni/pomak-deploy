import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'

import i18n from '../../i18n'
import { api } from '../../lib/api'
import type { SavedMealItem } from './model'
import { savedMealConflict } from './savedMealValidation'

export interface SavedMeal {
  id: string
  name: string
  items: SavedMealItem[]
}

async function refreshSavedMeals(queryClient: QueryClient) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['saved-meals'] }),
    queryClient.invalidateQueries({ queryKey: ['personal-plan-saved-meals'] }),
  ])
}

export function useSavedMeals() {
  return useQuery({
    queryKey: ['saved-meals', i18n.language],
    queryFn: async () => (await api.get<SavedMeal[]>('/nutrition/saved-meals/')).data,
    retry: false,
  })
}

export function useCreateSavedMeal() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (body: { id: string; name: string; items: Record<string, string | null>[] }) =>
      (await api.post<SavedMeal>('/nutrition/saved-meals/', body)).data,
    onSuccess: () => refreshSavedMeals(queryClient),
    onError: (error) => {
      if (savedMealConflict(error)) {
        // The first request may have committed even when its response was lost.
        // Show the server's existing saved meal on the next visit to the list.
        void refreshSavedMeals(queryClient)
      }
    },
  })
}

export function useDeleteSavedMeal() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => api.delete(`/nutrition/saved-meals/${id}/`),
    onSuccess: async () => {
      await Promise.all([
        refreshSavedMeals(queryClient),
        queryClient.invalidateQueries({ queryKey: ['personal-meal-plan'] }),
      ])
    },
  })
}
