import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Availability } from './availabilityModel'
import type { BillingPeriod, ComparablePrice, CoachService, Currency, PricingSummary, ServiceCategory } from './pricing'

import { api } from '../../lib/api'
import type { Point } from './geo'
import { type CoachCard, type Sharing, type Specialty, type WorkMode } from './api'
import type { CoachResults } from './resultsApi'

/** A coach in the directory: the public card (no street address) and whether they take clients. */
export interface DirectoryCoach extends CoachCard {
  accepting_clients: boolean
  location?: Point | null
  distance_km?: number
  /** Average stars of visible reviews (null without any) and how many; absent from older servers. */
  rating?: Rating
  /** The representative visible price with its unit; null without a price list, absent from older servers. */
  pricing?: PricingSummary | null
  /** How open to new clients; older servers send only accepting_clients. */
  availability?: Availability
  /** Whether this athlete saved the coach (private to him). */
  favorite?: boolean
  /** With a price filter: the coach's lowest price that the filter compares. */
  matched_price?: ComparablePrice | null
}

export interface Rating { average: number | null; count: number }

/**
 * recommended: taking clients, then best rated; distance: nearest first (needs lat/lon); rating: best
 * rated; price_asc / price_desc: by the price the price filter compares (needs price_unit).
 */
export type DirectorySort = 'recommended' | 'distance' | 'rating' | 'price_asc' | 'price_desc'

export interface DirectoryFilters {
  city?: string
  mode: '' | Exclude<WorkMode, 'both'>
  specialty: '' | Specialty
  q: string
  sort?: DirectorySort
  /** Reference point for distances (GPS or the map center), rounded. */
  lat?: number
  lon?: number
  /** The visible map area "south,west,north,east": only coaches pinned inside it. */
  bbox?: string
  /** Older fixed radius; the new map uses bbox instead. */
  radius_km?: number
  /** Kinds of service, comma separated: coaches offering at least one of them. */
  service?: string
  /** Prices compare only within one unit and one currency (no conversion). */
  price_unit?: BillingPeriod | ''
  currency?: Currency
  price_min?: string
  price_max?: string
  free_consultation?: '1' | ''
  accepting?: '1' | ''
  favorites?: '1' | ''
}

export type { ServiceCategory }

export interface Directory {
  coaches: DirectoryCoach[]
  /** Cities of listed coaches, for the filter. */
  cities: string[]
  specialties: Specialty[]
  /** More coaches matched than were returned (zoom the map in or filter). */
  truncated?: boolean
}

export interface CoachReview {
  id: string
  rating: number
  text: string
  /** First name only. */
  author: string
  created_at: string
  updated_at: string
  mine: boolean
  /** Always true: only clients with a confirmed collaboration of 14+ days can rate. */
  verified: boolean
  reply: string
  replied_at: string | null
  /** Only on the author's own review: an admin hid it. */
  hidden?: boolean
}

export interface CoachReviews extends Rating {
  reviews: CoachReview[]
  mine: CoachReview | null
  can_review: boolean
  /** While the collaboration is younger than review_after_days: when rating becomes possible. */
  review_available_from: string | null
  review_after_days: number
}

/** A review as the reviewed coach sees it. */
export interface ReceivedReview extends Omit<CoachReview, 'mine' | 'verified' | 'hidden'> {
  reported_at: string | null
  report_reason: string
  hidden: boolean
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
  /** The visible price list in the coach's order (informative only); absent from older servers. */
  services?: CoachService[]
  request: ConnectionRequest | null
  blocked: RequestBlock
  /** Results clients chose to share; absent from older servers. */
  results?: CoachResults
}

const DIRECTORY = ['coach-directory']
const MY_REQUESTS = ['coach-my-requests']
const COACH_REQUESTS = ['coach-requests']

export function useDirectory(filters: DirectoryFilters, enabled = true) {
  return useQuery({
    enabled,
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

/** `src`: where the athlete came from (list, map, favorites, compare, link, qr), for the coach's
 * profile statistics. It never changes the answer, so it is not part of the cache key. */
export function useDirectoryCoach(id: string | undefined, src?: string | null) {
  return useQuery({
    queryKey: [...DIRECTORY, 'coach', id],
    queryFn: async () => (await api.get<DirectoryCoachPage>(`/coach/directory/${id}/`, src ? { params: { src } } : undefined)).data,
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
    meta: { success: 'toast.requestSent' },
    networkMode: 'always',
    mutationFn: async (body: { coach_id: string; message: string } & Sharing) =>
      (await api.post<ConnectionRequest>('/coach/requests/', body)).data,
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: MY_REQUESTS }), qc.invalidateQueries({ queryKey: DIRECTORY })]),
  })
}

export function useCancelRequest() {
  const qc = useQueryClient()
  return useMutation({
    meta: { success: 'toast.requestCancelled' },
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
    meta: { success: 'toast.requestAnswered' },
    networkMode: 'always',
    mutationFn: async ({ id, answer }: { id: string; answer: 'accept' | 'decline' }) =>
      (await api.post(`/coach/requests/${id}/${answer}/`)).data,
    // Accepting adds a client: the lists, tasks and the overview change.
    onSettled: () => Promise.all([
      qc.invalidateQueries({ queryKey: COACH_REQUESTS }),
      qc.invalidateQueries({ queryKey: ['coach-dashboard'] }),
      qc.invalidateQueries({ queryKey: ['coach-tasks'] }),
      qc.invalidateQueries({ queryKey: ['coach-board'] }),
      qc.invalidateQueries({ queryKey: ['coach-conversations'] }),
    ]),
  })
}

const REVIEWS = ['coach-reviews']
const RECEIVED = ['coach-received-reviews']

export function useCoachReviews(coachId: string | undefined) {
  return useQuery({
    queryKey: [...REVIEWS, coachId],
    queryFn: async () => (await api.get<CoachReviews>(`/coach/directory/${coachId}/reviews/`)).data,
    enabled: !!coachId,
    retry: false,
  })
}

/** Save (or replace) the athlete's own review, or delete it with `null`. */
export function useSaveReview(coachId: string) {
  const qc = useQueryClient()
  return useMutation({
    meta: { success: 'toast.reviewSaved' },
    networkMode: 'always',
    mutationFn: async (body: { rating: number; text: string } | null) =>
      (body ? await api.put<CoachReviews>(`/coach/directory/${coachId}/review/`, body)
        : await api.delete<CoachReviews>(`/coach/directory/${coachId}/review/`)).data,
    onSuccess: (data) => {
      qc.setQueryData([...REVIEWS, coachId], data)
      // The card's average and the directory order change too.
      return qc.invalidateQueries({ queryKey: DIRECTORY })
    },
  })
}

export function useReceivedReviews(enabled = true) {
  return useQuery({
    queryKey: RECEIVED,
    queryFn: async () => (await api.get<Rating & { reviews: ReceivedReview[] }>('/coach/reviews/')).data,
    enabled,
  })
}

/** The coach's public answer (null removes it) or report of a review. */
export function useReviewAction() {
  const qc = useQueryClient()
  return useMutation({
    networkMode: 'always',
    mutationFn: async (action: { id: string; reply: string | null } | { id: string; report: string }) =>
      ('report' in action
        ? await api.post<ReceivedReview>(`/coach/reviews/${action.id}/report/`, { reason: action.report })
        : action.reply === null
          ? await api.delete<ReceivedReview>(`/coach/reviews/${action.id}/reply/`)
          : await api.put<ReceivedReview>(`/coach/reviews/${action.id}/reply/`, { reply: action.reply })).data,
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: RECEIVED }), qc.invalidateQueries({ queryKey: REVIEWS })]),
  })
}
