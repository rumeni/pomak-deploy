import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'

import i18n from '../../i18n'
import { api } from '../../lib/api'
import { uuid } from '../../lib/uuid'
import type { Weekday } from '../coach/plansApi'
import { LogMealError } from './logMealError'
import { entryFromSavedItem, type SavedMealItem } from './model'
import { savedMealConflict } from './savedMealValidation'
import { rememberFood, saveDrafts } from './store'
import type { MealKey } from './types'
import { unavailableItems, type PlanSlot } from './weeklyPlan'

const PLAN = ['week-plan']

export interface SavedMeal {
  id: string
  name: string
  items: SavedMealItem[]
  created_at?: string
  /** Sent back with an edit; missing on older servers. */
  updated_at?: string
}

/** A deleted or restored meal leaves or returns to the weekly plan as well. */
async function refreshSavedMeals(queryClient: QueryClient) {
  await Promise.all([queryClient.invalidateQueries({ queryKey: ['saved-meals'] }), queryClient.invalidateQueries({ queryKey: PLAN })])
}

/** One's own meals in the order they were made: Obrok 1, Obrok 2 ... */
export function useSavedMeals() {
  return useQuery({
    queryKey: ['saved-meals', i18n.language],
    queryFn: async () => (await api.get<SavedMeal[]>('/nutrition/saved-meals/')).data,
    select: inOrder,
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
    onSuccess: () => refreshSavedMeals(queryClient),
  })
}

export function useRestoreSavedMeal() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => api.post(`/nutrition/saved-meals/${id}/restore/`),
    onSuccess: () => refreshSavedMeals(queryClient),
  })
}

export interface SavedMealBody {
  id: string
  name: string
  items: Record<string, string | null>[]
  /** Missing for a new meal. */
  revision?: string
}

/** A new meal, or an edit of one (refused when it was changed elsewhere meanwhile). */
export function useSaveMeal(isNew: boolean) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (body: SavedMealBody) => (isNew
      ? await api.post<SavedMeal>('/nutrition/saved-meals/', body)
      : await api.put<SavedMeal>(`/nutrition/saved-meals/${body.id}/`, body)).data,
    onSuccess: () => refreshSavedMeals(queryClient),
  })
}

/** The weekly plan: which saved meal for which meal of which weekday, every week. */
export function useWeekPlan() {
  return useQuery({ queryKey: PLAN, queryFn: async () => (await api.get<PlanSlot[]>('/nutrition/meal-plan/')).data, retry: false })
}

const inOrder = (meals: SavedMeal[]) => [...meals].sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? ''))

/** Puts a meal in a field of the plan, or takes it out (null). */
export function useEditPlan() {
  const queryClient = useQueryClient()
  return useMutation({
    scope: { id: 'week-plan' },
    mutationFn: async ({ weekday, meal, savedMealId }: { weekday: Weekday; meal: MealKey; savedMealId: string | null }) => {
      const url = `/nutrition/meal-plan/days/${weekday}/${meal}/`
      if (savedMealId) await api.put(url, { saved_meal_id: savedMealId })
      else await api.delete(url)
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: PLAN }),
  })
}

/**
 * Writes a saved meal in the diary as it is now: read again first, so an edit made on another device
 * counts. Without internet the one on the phone is used. Nothing is written when a food is gone.
 */
export function useLogSavedMeal() {
  const queryClient = useQueryClient()
  return useMutation({
    networkMode: 'always',
    mutationFn: async ({ ownerId, saved, date, meal }: { ownerId: string; saved: SavedMeal; date: string; meal: MealKey }) => {
      let current: SavedMeal | undefined = saved
      try {
        const list = (await api.get<SavedMeal[]>('/nutrition/saved-meals/', { timeout: 5000 })).data
        queryClient.setQueryData(['saved-meals', i18n.language], list)
        current = list.find((m) => m.id === saved.id)
      } catch { /* offline: what is on the phone */ }
      if (!current?.items.length) throw new LogMealError('gone')
      if (unavailableItems(current)) throw new LogMealError('foodGone')
      const now = new Date()
      await saveDrafts(ownerId, current.items.flatMap((item) => entryFromSavedItem(item, uuid(), date, meal, now) ?? []))
      // The diary is written; a list of recent foods that is not must not invite a second try.
      await Promise.allSettled(current.items.flatMap((item) => (item.food ? [rememberFood(ownerId, item.food)] : [])))
    },
  })
}
