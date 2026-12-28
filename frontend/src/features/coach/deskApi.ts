import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'

import { api } from '../../lib/api'
import type { ExerciseProgress, PerformedExercise } from '../progress/api'
import { accessRegistry, dashboardAccess, type ServerAccess } from './access'
import { useCoachDashboard } from './api'
import { visibleBoard, type Board, type PackageState, type ServiceState } from './board'
import type { StatSource } from './statsApi'

const BOARD = ['coach-board']
const PAYMENTS = ['coach-payments']
const BUSINESS = ['coach-business']
const MY_PROPOSALS = ['coach-my-proposals']

/** The board under the access known now; read again when a client's consents changed since. */
export function useBoard() {
  const qc = useQueryClient()
  const dashboard = useCoachDashboard()
  const query = useQuery({
    queryKey: BOARD,
    queryFn: async () => (await api.get<Board>('/coach/board/')).data,
    refetchInterval: 60_000,
  })
  const registry = accessRegistry(qc)
  // Not memoised on the registry: it changes in place, so every render judges again.
  const { clients, stale } = visibleBoard(query.data, dashboardAccess(dashboard.data, registry), registry)
  const staleKey = stale.join()
  useEffect(() => {
    if (staleKey) void qc.invalidateQueries({ queryKey: BOARD })
  }, [staleKey, qc])
  return { ...query, clients, periods: query.data?.periods ?? null }
}

export function useClientLabels(clientId: string) {
  const qc = useQueryClient()
  return useMutation({
    networkMode: 'always',
    mutationFn: async (body: { connection_id: string; favorite?: boolean; tags?: string[] }) =>
      (await api.patch<{ connection_id: string; favorite: boolean; tags: string[] }>(`/coach/clients/${clientId}/labels/`, body)).data,
    onSuccess: ({ connection_id, favorite, tags }) => {
      qc.setQueryData<Board>(BOARD, (old) => old && {
        ...old, clients: old.clients.map((c) => (c.connection_id === connection_id ? { ...c, favorite, tags } : c)),
      })
    },
  })
}

// ---- the weekly check-in as an agreement ----

export interface CheckinSetup { connection_id: string | null; weekday: number | null; reminders: boolean; reminded_on: string | null }

export function useSetCheckinDay(clientId: string) {
  const qc = useQueryClient()
  return useMutation({
    meta: { success: 'desk.toast.checkinDay' },
    networkMode: 'always',
    mutationFn: async (body: { connection_id: string; weekday: number | null }) =>
      (await api.put<CheckinSetup>(`/coach/clients/${clientId}/checkin/`, body)).data,
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: BOARD }), qc.invalidateQueries({ queryKey: ['coach-tasks'] })]),
  })
}

export function useRemindCheckin(clientId: string) {
  return useMutation({
    meta: { success: 'desk.toast.reminded' },
    networkMode: 'always',
    mutationFn: async (body: { connection_id: string; week: string }) =>
      (await api.post<CheckinSetup>(`/coach/clients/${clientId}/checkin/remind/`, body)).data,
  })
}

/** The client: the day agreed with the coach and whether to be reminded. */
export function useMyCheckinSetup(enabled: boolean) {
  return useQuery({
    queryKey: ['coach-my-checkin'],
    queryFn: async () => (await api.get<CheckinSetup>('/coach/checkin/')).data,
    enabled,
    retry: false,
  })
}

export function useSaveMyReminders() {
  const qc = useQueryClient()
  return useMutation({
    networkMode: 'always',
    mutationFn: async (body: { connection_id: string; reminders: boolean }) => (await api.patch<CheckinSetup>('/coach/checkin/', body)).data,
    onSuccess: (data) => qc.setQueryData(['coach-my-checkin'], data),
  })
}

export function useReviewWeek(clientId: string, monday: string) {
  const qc = useQueryClient()
  return useMutation({
    meta: { success: 'desk.toast.weekReviewed' },
    networkMode: 'always',
    mutationFn: async (body: { connection_id: string; message_id?: string; comment?: string; next_steps?: string }) =>
      (await api.post<{ reviewed_at: string; next_steps: string }>(`/coach/clients/${clientId}/weeks/${monday}/reviewed/`, body)).data,
    onSuccess: () => Promise.all([
      qc.invalidateQueries({ queryKey: ['coach-client-week', clientId, monday] }),
      qc.invalidateQueries({ queryKey: ['coach-tasks'] }),
      qc.invalidateQueries({ queryKey: BOARD }),
      qc.invalidateQueries({ queryKey: ['coach-dashboard'] }),
      qc.invalidateQueries({ queryKey: ['coach-messages'] }),
    ]),
  })
}

// ---- the starting questionnaire ----

export const INTAKE_TEXTS = ['goals', 'experience', 'equipment', 'activities', 'limitations', 'expectations', 'notes'] as const
export type IntakeText = typeof INTAKE_TEXTS[number]
export const INTAKE_PLACES = ['gym', 'home', 'outdoor', 'mixed'] as const
export type IntakePlace = typeof INTAKE_PLACES[number]
export type IntakeAnswers = Record<IntakeText, string> & { days_per_week: number | null; place: IntakePlace | '' }
export type Intake = IntakeAnswers & { updated_at: string }

export function useMyIntake(enabled: boolean) {
  return useQuery({
    queryKey: ['coach-my-intake'],
    queryFn: async () => (await api.get<{ connection_id: string | null; intake: Intake | null }>('/coach/intake/')).data,
    enabled,
    retry: false,
  })
}

export function useSaveIntake() {
  const qc = useQueryClient()
  return useMutation({
    meta: { success: 'desk.toast.intakeSaved' },
    networkMode: 'always',
    mutationFn: async (body: IntakeAnswers & { connection_id: string }) =>
      (await api.put<{ connection_id: string; intake: Intake }>('/coach/intake/', body)).data,
    onSuccess: (data) => qc.setQueryData(['coach-my-intake'], data),
  })
}

export function useDeleteIntake() {
  const qc = useQueryClient()
  return useMutation({
    meta: { success: 'desk.toast.intakeDeleted' },
    networkMode: 'always',
    mutationFn: async (connectionId: string) => { await api.delete('/coach/intake/', { params: { connection_id: connectionId } }) },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['coach-my-intake'] }),
  })
}

export function useClientIntake(clientId: string) {
  return useQuery({
    queryKey: ['coach-client-intake', clientId],
    queryFn: async () => (await api.get<{ access: ServerAccess; intake: Intake | null }>(`/coach/clients/${clientId}/intake/`)).data,
    retry: false,
    refetchInterval: 60_000,
  })
}

// ---- goals the coach suggests ----

export const PROPOSAL_KINDS = ['workouts_per_week', 'weight', 'waist', 'chest', 'hips', 'arm', 'thigh'] as const
export type ProposalKind = typeof PROPOSAL_KINDS[number]

export interface GoalProposal {
  id: string
  kind: string
  target_value: string
  target_date: string | null
  note: string
  status: 'pending' | 'accepted' | 'declined' | 'withdrawn'
  created_at: string
  responded_at: string | null
  goal_id: string | null
}

interface ClientProposals { access: ServerAccess; proposals: GoalProposal[] }

export function useClientProposals(clientId: string) {
  return useQuery({
    queryKey: ['coach-client-proposals', clientId],
    queryFn: async () => (await api.get<ClientProposals>(`/coach/clients/${clientId}/goal-proposals/`)).data,
    retry: false,
    refetchInterval: 60_000,
  })
}

export function useProposeGoal(clientId: string) {
  const qc = useQueryClient()
  return useMutation({
    meta: { success: 'desk.toast.goalProposed' },
    networkMode: 'always',
    mutationFn: async (body: { id: string; connection_id: string; kind: string; target_value: string; target_date: string | null; note: string }) =>
      (await api.post<ClientProposals>(`/coach/clients/${clientId}/goal-proposals/`, body)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['coach-client-proposals', clientId] }),
  })
}

export function useWithdrawProposal(clientId: string) {
  const qc = useQueryClient()
  return useMutation({
    networkMode: 'always',
    mutationFn: async (id: string) => { await api.delete(`/coach/clients/${clientId}/goal-proposals/${id}/`) },
    onSettled: () => qc.invalidateQueries({ queryKey: ['coach-client-proposals', clientId] }),
  })
}

export function useMyProposals(enabled: boolean) {
  return useQuery({
    queryKey: MY_PROPOSALS,
    queryFn: async () => (await api.get<{ connection_id: string | null; coach_name: string | null; proposals: GoalProposal[]; accepted_goal_ids: string[] }>('/coach/goal-proposals/')).data,
    enabled,
    retry: false,
  })
}

export function useAnswerProposal() {
  const qc = useQueryClient()
  return useMutation({
    meta: { success: 'desk.toast.goalAnswered' },
    networkMode: 'always',
    mutationFn: async ({ id, ...body }: { id: string; accept: boolean; replace?: boolean; start_value?: string }) =>
      (await api.post<GoalProposal>(`/coach/goal-proposals/${id}/answer/`, body)).data,
    onSettled: () => Promise.all([
      qc.invalidateQueries({ queryKey: MY_PROPOSALS }), qc.invalidateQueries({ queryKey: ['goals'] }),
      qc.invalidateQueries({ queryKey: ['week'] }), qc.invalidateQueries({ queryKey: ['progress', 'streak'] }),
      qc.invalidateQueries({ queryKey: ['measurements'] }),
    ]),
  })
}

// ---- the client's exercises ----

export function useClientExercises(clientId: string) {
  const { i18n } = useTranslation()
  return useQuery({
    queryKey: ['coach-client-exercises', clientId, i18n.language],
    queryFn: async () => (await api.get<{ access: ServerAccess; exercises: PerformedExercise[] }>(`/coach/clients/${clientId}/exercises/`)).data,
    retry: false,
  })
}

export function useClientExercise(clientId: string, exerciseId: string) {
  const { i18n } = useTranslation()
  return useQuery({
    queryKey: ['coach-client-exercise', clientId, exerciseId, i18n.language],
    queryFn: async () => (await api.get<ExerciseProgress & { access: ServerAccess }>(`/coach/clients/${clientId}/exercises/${exerciseId}/`)).data,
    retry: false,
  })
}

// ---- files ----

export const EXPORT_KINDS = ['report', 'workouts', 'exercise', 'sessions', 'packages'] as const
export type ExportKind = typeof EXPORT_KINDS[number]

/** A refused file still carries the server's words, but as a blob: read them back as JSON. */
export async function fetchClientFile(clientId: string, params: { kind: ExportKind; from?: string; to?: string; exercise_id?: string }): Promise<Blob> {
  try {
    return (await api.get<Blob>(`/coach/clients/${clientId}/export/`, { params, responseType: 'blob' })).data
  } catch (error) {
    const response = (error as { response?: { data?: unknown } }).response
    if (response?.data instanceof Blob) {
      try { response.data = JSON.parse(await response.data.text()) } catch { /* not JSON: the general message */ }
    }
    throw error
  }
}

// ---- business ----

export interface Money { currency: string; agreed: string; paid: string; paid_this_month: string; overdue: string; outstanding: string }
export interface Business {
  clients: { client_id: string; connection_id: string; name: string; package: (Omit<PackageState, 'expiring'> & { expiring: object | null }) | null; service: ServiceState | null; next_package?: { name: string; total: number; valid_from: string } | null }[]
  money: Money[]
}

export function useBusiness() {
  return useQuery({ queryKey: BUSINESS, queryFn: async () => (await api.get<Business>('/coach/business/')).data })
}

export interface Payment {
  id: string
  connection_id: string
  client: { id: string; name: string }
  ended: boolean
  description: string
  amount: string
  paid: string
  currency: string
  status: 'unpaid' | 'partial' | 'paid'
  period_from: string | null
  period_to: string | null
  due_on: string | null
  paid_on: string | null
  overdue: boolean
  note: string
  created_at: string
}

export type PaymentInput = Pick<Payment, 'connection_id' | 'description' | 'amount' | 'paid' | 'currency' | 'period_from' | 'period_to' | 'due_on' | 'paid_on' | 'note'>

export function usePayments() {
  return useQuery({ queryKey: PAYMENTS, queryFn: async () => (await api.get<Payment[]>('/coach/payments/')).data })
}

export function useSavePayment() {
  const qc = useQueryClient()
  return useMutation({
    meta: { success: 'desk.toast.paymentSaved' },
    networkMode: 'always',
    mutationFn: async ({ id, isNew, ...body }: PaymentInput & { id: string; isNew: boolean }) =>
      (isNew ? await api.post<Payment>('/coach/payments/', { id, ...body }) : await api.put<Payment>(`/coach/payments/${id}/`, body)).data,
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: PAYMENTS }), qc.invalidateQueries({ queryKey: BUSINESS })]),
  })
}

export function useDeletePayment() {
  const qc = useQueryClient()
  return useMutation({
    meta: { success: 'desk.toast.paymentDeleted' },
    networkMode: 'always',
    mutationFn: async (id: string) => { await api.delete(`/coach/payments/${id}/`) },
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: PAYMENTS }), qc.invalidateQueries({ queryKey: BUSINESS })]),
  })
}

export const LEAD_PERIODS = [7, 30, 90] as const
export type LeadPeriod = typeof LEAD_PERIODS[number]

export interface Leads {
  days: number
  views: number
  sources: { source: StatSource; count: number }[]
  request_sources: { source: StatSource; count: number }[]
  requests: { received: number; pending: number; accepted: number; declined: number; cancelled: number }
  started: { total: number; from_invitations: number; from_requests: number }
  active_clients: number
  availability: { state: 'open' | 'limited' | 'waitlist' | 'closed'; open_spots: number | null }
}

export function useLeads(days: LeadPeriod) {
  return useQuery({ queryKey: ['coach-leads', days], queryFn: async () => (await api.get<Leads>('/coach/leads/', { params: { days } })).data })
}

/** One client's place on the board, by collaboration (null until loaded, or once it is over). */
export function useBoardClient(connectionId: string) {
  return useBoard().clients.find((c) => c.connection_id === connectionId) ?? null
}
