import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'

import i18n from '../../i18n'
import { api } from '../../lib/api'
import type { Food, FoodState } from '../nutrition/api'
import type { Equipment, Exercise, MeasurementType, Muscle } from '../training/api'

export type Kind = 'food' | 'exercise'
export type Status = 'published' | 'draft' | 'archived'

interface StudioItem {
  id: string
  status: Status
  /** Sent back with an edit, so that two editors never overwrite each other. */
  revision: string
  name: string
  name_en: string
  aliases: string
}

export interface StudioPortion {
  name: string
  name_en: string
  grams: string
}

/** Unlike the public Food: both languages, and values exactly as stored. */
export interface StudioFood extends StudioItem {
  source: Food['source']
  source_ref: string
  verified: boolean
  category: string
  state: FoodState
  kcal: string
  protein_g: string | null
  carbs_g: string | null
  fat_g: string | null
  fiber_g: string | null
  barcode: string
  portions: StudioPortion[]
}

export interface StudioCategory {
  muscle: Muscle
  focus: string
  joint: string
}

export interface StudioExercise extends StudioItem {
  slug: string | null
  muscle: Muscle
  equipment: Equipment
  measurement: MeasurementType
  load_mode: Exercise['load_mode']
  unilateral: boolean
  categories: StudioCategory[]
  instructions: string
  instructions_en: string
  /** Somebody already trains with it: how it is measured can no longer change. */
  recording_locked?: boolean
  /** Suggested programs and workouts that contain it. */
  used_in?: string[]
}

export interface ItemOf {
  food: StudioFood
  exercise: StudioExercise
}

type ReadOnly = 'id' | 'status' | 'revision' | 'source' | 'source_ref' | 'verified' | 'slug' | 'recording_locked' | 'used_in'
export type FoodBody = Omit<StudioFood, ReadOnly>
export type ExerciseBody = Omit<StudioExercise, ReadOnly>

export interface Change {
  id: string
  kind: Kind
  object_id: string
  name: string
  action: 'create' | 'update' | 'revert' | 'publish' | 'archive' | 'restore' | 'verify'
  /** Null once the editor's account is deleted. */
  editor: string | null
  created_at: string
  changes: { field: string; before: unknown; after: unknown }[]
}

interface Page<T> {
  results: T[]
  more: boolean
}

export interface Summary {
  foods: number
  food_drafts: number
  foods_unverified: number
  exercises: number
  exercise_drafts: number
}

const url = (kind: Kind) => (kind === 'food' ? '/studio/foods/' : '/studio/exercises/')

export function useSummary() {
  return useQuery({ queryKey: ['studio', 'summary'], queryFn: async () => (await api.get<Summary>('/studio/summary/')).data })
}

export function useStudioList<K extends Kind>(kind: K, filter: { q: string; status: string; category: string }) {
  return useInfiniteQuery({
    queryKey: ['studio', 'list', kind, i18n.language, filter],
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => (await api.get<Page<ItemOf[K]>>(url(kind), {
      params: { q: filter.q || undefined, status: filter.status, category: filter.category || undefined, offset: pageParam || undefined },
    })).data,
    getNextPageParam: (last, pages) => (last.more ? pages.reduce((sum, page) => sum + page.results.length, 0) : undefined),
  })
}

/**
 * The item being edited. Loaded once when the screen opens and then changed only by what the editor
 * does: a refetch in the background must not replace a half-finished edit.
 */
export function useStudioItem<K extends Kind>(kind: K, id: string | undefined) {
  return useQuery({
    queryKey: ['studio', 'item', kind, id],
    queryFn: async () => (await api.get<ItemOf[K]>(`${url(kind)}${id}/`)).data,
    enabled: !!id,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
}

export function useChanges(objectId?: string) {
  return useInfiniteQuery({
    queryKey: ['studio', 'changes', objectId ?? 'all'],
    initialPageParam: '',
    queryFn: async ({ pageParam }) => (await api.get<Page<Change>>('/studio/changes/', {
      params: { object_id: objectId, before: pageParam || undefined },
    })).data,
    getNextPageParam: (last) => (last.more ? last.results[last.results.length - 1]?.id : undefined),
  })
}

function onSaved<K extends Kind>(queryClient: QueryClient, kind: K, item: ItemOf[K]) {
  queryClient.setQueryData(['studio', 'item', kind, item.id], item)
  for (const part of ['list', 'changes', 'summary']) void queryClient.invalidateQueries({ queryKey: ['studio', part] })
  // The editor's own app shows the same library.
  const shown = kind === 'food' ? ['foods', 'recent-foods', 'recipes'] : ['exercises', 'routines', 'programs']
  for (const key of shown) void queryClient.invalidateQueries({ queryKey: [key] })
}

export interface SaveRequest<K extends Kind> {
  id: string
  /** Missing for a new item. */
  revision?: string
  publish: boolean
  body: K extends 'food' ? FoodBody : ExerciseBody
}

export function useSaveItem<K extends Kind>(kind: K) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, revision, publish, body }: SaveRequest<K>) => (revision
      ? await api.patch<ItemOf[K]>(`${url(kind)}${id}/`, { ...body, revision, publish })
      : await api.post<ItemOf[K]>(url(kind), { ...body, id, publish })).data,
    onSuccess: (item) => onSaved(queryClient, kind, item),
  })
}

export type ItemAction = { name: 'archive' | 'restore' | 'verify' } | { name: 'revert'; change_id: string; revision: string }

export function useItemAction<K extends Kind>(kind: K, id: string | undefined) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ name, ...body }: ItemAction) => (await api.post<ItemOf[K]>(`${url(kind)}${id}/${name}/`, body)).data,
    onSuccess: (item) => onSaved(queryClient, kind, item),
  })
}
