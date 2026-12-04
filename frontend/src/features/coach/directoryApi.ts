import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '../../lib/api'
import type { Point } from './geo'
import { type CoachCard, type Sharing, type Specialty, type WorkMode } from './api'

/** A coach in the directory: the public card (no street address) and whether they take clients. */
export interface DirectoryCoach extends CoachCard {
  accepting_clients: boolean
  location?: Point | null
  distance_km?: number
}

export interface DirectoryFilters {
  city: string
  mode: '' | Exclude<WorkMode, 'both'>
  specialty: '' | Specialty
  q: string
  lat?: number
  lon?: number
  radius_km?: number
}

export interface Directory {
  coaches: DirectoryCoach[]
  /** Cities of listed coaches, for the filter. */
  cities: string[]
  specialties: Specialty[]
}

export type RequestStatus = 'pending' | 'accepted' | 'declined' | 'cancelled'

export interface ConnectionRequest extends Sharing {
  id: string
  status: RequestStatus
  message: string
  created_at: string
  responded_at: string | null
  coach: { id: string; name: string; photo?: string | null }
  client: { id: string; name: string }
}

/** Why the athlete cannot ask this coach right now (null: they can). */
export type RequestBlock = 'is_coach' | 'connected' | 'has_coach' | 'pending_elsewhere' | 'not_accepting' | null

export interface DirectoryCoachPage {
  coach: DirectoryCoach
  request: ConnectionRequest | null
  blocked: RequestBlock
}

const DIRECTORY = ['coach-directory']
const MY_REQUESTS = ['coach-my-requests']
const COACH_REQUESTS = ['coach-requests']

export function useDirectory(filters: DirectoryFilters) {
  return useQuery({
    queryKey: [...DIRECTORY, filters],
    queryFn: async () => {
      const params = Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== '' && v !== undefined))
      return (await api.get<Directory>('/coach/directory/', { params })).data
    },
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    gcTime: filters.lat !== undefined ? 0 : 5 * 60_000,
  })
}

export function useDirectoryCoach(id: string | undefined) {
  return useQuery({
    queryKey: [...DIRECTORY, 'coach', id],
    queryFn: async () => (await api.get<DirectoryCoachPage>(`/coach/directory/${id}/`)).data,
    enabled: !!id,
    retry: false,
  })
}

/** The athlete's waiting request and the ones answered lately. */
export function useMyRequests(enabled = true) {
  return useQuery({
    queryKey: MY_REQUESTS,
    queryFn: async () => (await api.get<ConnectionRequest[]>('/coach/requests/mine/')).data,
    enabled,
    staleTime: 30_000,
  })
}

export function useSendRequest() {
  const qc = useQueryClient()
  return useMutation({
    networkMode: 'always',
    mutationFn: async (body: { coach_id: string; message: string } & Sharing) =>
      (await api.post<ConnectionRequest>('/coach/requests/', body)).data,
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: MY_REQUESTS }), qc.invalidateQueries({ queryKey: DIRECTORY })]),
  })
}

export function useCancelRequest() {
  const qc = useQueryClient()
  return useMutation({
    networkMode: 'always',
    mutationFn: async (id: string) => (await api.post<ConnectionRequest>(`/coach/requests/${id}/cancel/`)).data,
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: MY_REQUESTS }), qc.invalidateQueries({ queryKey: DIRECTORY })]),
  })
}

export interface RequestPage {
  results: ConnectionRequest[]
  /** The id to continue after, or null on the last page. */
  next: string | null
  /** All waiting requests (first page only). */
  count: number | null
}

/**
 * Requests waiting for this coach, oldest first, a page at a time. Asked on its own (not only when
 * the overview's count says so) and again every minute and on return to the app, so a new
 * request shows up without reloading.
 */
export function useCoachRequests(enabled = true) {
  return useInfiniteQuery({
    queryKey: COACH_REQUESTS,
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) =>
      (await api.get<RequestPage>('/coach/requests/', { params: pageParam ? { after: pageParam } : undefined })).data,
    getNextPageParam: (last) => last.next,
    enabled,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  })
}

export function useAnswerRequest() {
  const qc = useQueryClient()
  return useMutation({
    networkMode: 'always',
    mutationFn: async ({ id, answer }: { id: string; answer: 'accept' | 'decline' }) =>
      (await api.post(`/coach/requests/${id}/${answer}/`)).data,
    // Accepting adds a client: the lists, tasks and the overview change.
    onSettled: () => Promise.all([
      qc.invalidateQueries({ queryKey: COACH_REQUESTS }),
      qc.invalidateQueries({ queryKey: ['coach-dashboard'] }),
      qc.invalidateQueries({ queryKey: ['coach-tasks'] }),
      qc.invalidateQueries({ queryKey: ['coach-conversations'] }),
    ]),
  })
}
