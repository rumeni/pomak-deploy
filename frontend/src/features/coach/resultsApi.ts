import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '../../lib/api'

export type ResultKind = 'weight' | 'waist'

/** A client's result as others see it on the coach's profile. */
export interface CoachResult {
  id: string
  kind: ResultKind
  unit: 'kg' | 'cm'
  /** e.g. "-6.6"; the actual measurements are never part of what others get. */
  change: string
  weeks: number
  /** First name, only when the client allowed it. */
  name: string | null
  /** Whether before/after pictures can be shown (signed-in viewers only). */
  photos: boolean
  /** Changes when the client changes the result: part of the picture address, so caches renew. */
  version?: number
}

export type ResultGoal = 'fat_loss' | 'muscle_gain' | 'recomposition' | 'maintenance'

export interface ResultDistribution {
  service: string | null
  goal: ResultGoal
  count: number
  median_pct: number
  low_pct: number
  high_pct: number
  /** Median length; results are only compared within weeks_min…weeks_max. */
  weeks: number
  weeks_min: number
  weeks_max: number
}

/** "−6,5 %" with a real minus sign. */
export function pctLabel(value: number, locale: string): string {
  const text = Math.abs(value).toLocaleString(locale, { maximumFractionDigits: 1 })
  return `${value < 0 ? '−' : value > 0 ? '+' : ''}${text} %`
}

export interface CoachResults {
  items: CoachResult[]
  /** How weight results spread, by goal (coach-wide when `service` is null, else per package),
   * only for groups of at least `min_group` clients. Percent of body weight. */
  distributions?: ResultDistribution[]
  min_group?: number
}

export interface ResultOption { kind: ResultKind; unit: 'kg' | 'cm'; start_value: string; end_value: string; start_date: string; end_date: string; change: string }

export interface MyConsent extends CoachResult {
  start_value: string
  end_value: string
  show_name: boolean
  featured: boolean
  start_date: string
  end_date: string
  before_photo: string | null
  after_photo: string | null
}

export interface ConsentPage {
  eligible: boolean
  options: ResultOption[]
  consent: MyConsent | null
  photos: { id: string; taken_on: string; pose: string }[]
}

export function resultPhotoPath(id: string, which: 'before' | 'after', version?: number): string {
  return `/coach/transformations/${id}/photo/${which}/${version ? `?v=${version}` : ''}`
}

const MINE = (coachId: string) => ['coach-result-consent', coachId]

/** The client's consent for this coach, with what could be shared. */
export function useMyConsent(coachId: string | undefined) {
  return useQuery({
    queryKey: MINE(coachId ?? ''),
    queryFn: async () => (await api.get<ConsentPage>('/coach/transformation/', { params: { coach: coachId } })).data,
    enabled: !!coachId,
  })
}

export interface ConsentInput { kind: ResultKind; show_name: boolean; before_photo: string | null; after_photo: string | null }

export function useSaveConsent(coachId: string) {
  const qc = useQueryClient()
  return useMutation({
    meta: { success: 'toast.consentSaved' },
    mutationFn: async (input: ConsentInput) => (await api.put<MyConsent>('/coach/transformation/', { coach: coachId, ...input })).data,
    onSettled: () => Promise.all([qc.invalidateQueries({ queryKey: MINE(coachId) }), qc.invalidateQueries({ queryKey: ['coach-directory'] })]),
  })
}

export function useWithdrawConsent(coachId: string) {
  const qc = useQueryClient()
  return useMutation({
    meta: { success: 'toast.consentWithdrawn' },
    mutationFn: async () => { await api.delete('/coach/transformation/', { params: { coach: coachId } }) },
    onSettled: () => Promise.all([qc.invalidateQueries({ queryKey: MINE(coachId) }), qc.invalidateQueries({ queryKey: ['coach-directory'] })]),
  })
}

export interface ReceivedResult extends MyConsent { client: string | null }

/** The coach's received results: he chooses which ones his profile shows. */
export function useReceivedResults(enabled = true) {
  return useQuery({
    queryKey: ['coach-results-received'],
    queryFn: async () => (await api.get<{ items: ReceivedResult[]; max_featured: number }>('/coach/transformations/')).data,
    enabled,
  })
}

export function useFeatureResult() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, featured }: { id: string; featured: boolean }) => (await api.patch(`/coach/transformations/${id}/`, { featured })).data,
    onSettled: () => qc.invalidateQueries({ queryKey: ['coach-results-received'] }),
  })
}

/** "−6,6 kg" with the app's number format and a real minus sign. */
export function resultChange(change: string, unit: string, locale: string): string {
  const value = Number(change)
  const text = Math.abs(value).toLocaleString(locale, { maximumFractionDigits: 1 })
  return `${value < 0 ? '−' : value > 0 ? '+' : ''}${text} ${unit}`
}
