import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'

import { api } from '../../lib/api'
import type { Directory, DirectoryCoach, DirectoryCoachPage } from './directoryApi'

export type FavoriteSort = 'added' | 'name' | 'rating'
export interface FavoriteCoachCard extends DirectoryCoach { saved_at: string }
export interface Favorites { coaches: FavoriteCoachCard[]; max: number }

const FAVORITES = ['coach-favorites']

/** The athlete's saved coaches that are still listed (the server drops the others). */
export function useFavorites(q: string, sort: FavoriteSort) {
  return useQuery({
    queryKey: [...FAVORITES, { q, sort }],
    queryFn: async () => (await api.get<Favorites>('/coach/favorites/', { params: { ...(q ? { q } : {}), sort } })).data,
    placeholderData: keepPreviousData,
  })
}

/** Every cached card of this coach shows the new heart at once: lists, map, profile, favorites. */
function markEverywhere(qc: QueryClient, coachId: string, favorite: boolean) {
  const mark = <T extends DirectoryCoach>(c: T): T => (c.id === coachId ? { ...c, favorite } : c)
  qc.setQueriesData<Directory | DirectoryCoachPage>({ queryKey: ['coach-directory'] }, (old) => {
    if (!old) return old
    if ('coaches' in old) return { ...old, coaches: old.coaches.map(mark) }
    if ('coach' in old) return { ...old, coach: mark(old.coach) }
    return old
  })
  qc.setQueriesData<Favorites>({ queryKey: FAVORITES }, (old) =>
    old && !favorite ? { ...old, coaches: old.coaches.filter((c) => c.id !== coachId) } : old)
}

/** One tap saves or removes; shown at once, put back if the server refuses, then confirmed. */
export function useToggleFavorite() {
  const qc = useQueryClient()
  return useMutation({
    networkMode: 'always',
    mutationFn: async ({ coachId, favorite }: { coachId: string; favorite: boolean }) => {
      if (favorite) await api.put(`/coach/favorites/${coachId}/`)
      else await api.delete(`/coach/favorites/${coachId}/`)
    },
    onMutate: async ({ coachId, favorite }) => {
      await Promise.all([qc.cancelQueries({ queryKey: ['coach-directory'] }), qc.cancelQueries({ queryKey: FAVORITES })])
      markEverywhere(qc, coachId, favorite)
    },
    onError: (_error, { coachId, favorite }) => markEverywhere(qc, coachId, !favorite),
    onSettled: () => Promise.all([
      qc.invalidateQueries({ queryKey: FAVORITES }),
      qc.invalidateQueries({ queryKey: ['coach-directory'] }),
    ]),
  })
}
