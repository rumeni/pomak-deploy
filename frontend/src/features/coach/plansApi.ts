import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '../../lib/api'
import { withNotes, type ProgramChange, type ProgramWeek } from '../training/myProgram'
import type { ServerAccess } from './access'

/** 0 = Monday ... 6 = Sunday (as on the server). */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6
export const WEEKDAYS: Weekday[] = [0, 1, 2, 3, 4, 5, 6]

export interface ProgramTemplate {
  id: string
  name: string
  notes: string
  /** How long it runs; null: the last of its weeks repeats until the coach changes the plan. */
  weeks: number | null
  /** Week 1. */
  days: { weekday: Weekday; routine: { id: string; name: string; archived: boolean } }[]
  program_weeks: ProgramWeek[]
  updated_at: string
}

/** What a coach edits in a program. `ends`: over after its last week, which repeats otherwise. */
export interface TemplateContent {
  name: string
  notes: string
  program_weeks: ProgramWeek[]
  ends: boolean
}

export interface TemplateInput {
  name: string
  notes: string
  weeks: number | null
  program_weeks: ProgramWeek[]
}

export interface PlanSet {
  set_type: 'warmup' | 'working'
  reps_min: number | null
  reps_max: number | null
  weight_kg: string | null
  duration_seconds: number | null
  distance_m: number | null
  rpe: string | null
}

/** A plan day: what was prescribed (frozen), and the client's routine to train with (null once gone). */
export interface PlanRoutine {
  id: string | null
  name: string
  /** The week's words for this day (a deload, a circuit), when the program has them. */
  notes?: string
  individual_edit?: boolean
  exercises: {
    exercise_id: string
    name: string
    name_en: string
    measurement: string
    /** Older frozen prescriptions lack these configuration fields. */
    load_mode?: 'total' | 'per_side'
    unilateral?: boolean
    rest_seconds: number | null
    notes: string
    /** Missing in plan days frozen before supersets. */
    superset?: number | null
    sets: PlanSet[]
  }[]
}

export interface PlanVersion {
  id: string
  name: string
  reason: string
  valid_from: string
  valid_until: string | null
  weeks: number | null
  template_id: string | null
  created_at: string
  state: 'past' | 'current' | 'upcoming'
  /** Which of the program's weeks `days` is: this week's while the version is current. */
  week?: number
  days: { weekday: Weekday; routine: PlanRoutine | null }[]
  sequential?: boolean
  next_weekday?: Weekday | null
  sequence_index?: number
  sequence_complete?: boolean
  can_skip_week?: boolean
  skipped_weeks?: Record<string, number>
  /** All its weeks, names only. */
  program_weeks?: { weekday: Weekday; name: string }[][]
}

/** The coach's view of a client's plan, with the access it was read under. */
export interface ClientPlanResponse {
  access: ServerAccess
  plan: ClientPlan | null
}

export interface ClientPlan {
  id: string
  today: {
    weekday: Weekday
    routine: PlanRoutine | null
    week?: number
    assigned_slot?: { version_id: string; index: number }
    /** What this week adds to the client's own copy of the workout. */
    changes?: Omit<ProgramChange, 'scope'>[]
  } | null
  current_version_id: string | null
  versions: PlanVersion[]
}

/** One day of a plan change: keep a routine of the plan, copy one of the coach's, or a tailored one. */
export type PlanDayInput =
  | { weekday: Weekday; keep_routine_id: string }
  | { weekday: Weekday; routine_id: string }
  | { weekday: Weekday; routine: TailoredRoutine }

export interface TailoredRoutine {
  name: string
  notes: string
  exercises: { exercise_id: string; rest_seconds: number | null; notes: string; superset?: number | null; sets: PlanSet[] }[]
}

export interface PlanVersionInput {
  /** The collaboration the editor was opened for. */
  connection_id: string
  valid_from: string
  weeks: number | null
  name: string
  reason: string
  request_id: string
  days: PlanDayInput[]
}

const TEMPLATES = ['coach-templates']
const planKey = (clientId: string) => ['coach-client-plan', clientId]
const MY_PLAN = ['coach-my-plan']

export function useTemplates() {
  return useQuery({
    queryKey: TEMPLATES,
    queryFn: async () => (await api.get<ProgramTemplate[]>('/coach/templates/')).data,
  })
}

/**
 * Saves an edit of a program: only what it changes, on top of what is saved by the time it is sent.
 * Quick edits one after another are sent in order and never undo each other.
 */
export function useSaveTemplate() {
  const qc = useQueryClient()
  return useMutation({
    networkMode: 'always',
    scope: { id: 'coach-template' },
    mutationFn: async ({ id, edit, madeOn }: {
      id: string
      edit: Partial<TemplateContent>
      /** The program as it was on the screen; a new one starts from this. */
      madeOn: TemplateContent & { revision?: string | null }
    }) => {
      const saved = qc.getQueryData<ProgramTemplate[]>(TEMPLATES)?.find((x) => x.id === id)
      const now: TemplateContent = saved ? { name: saved.name, notes: saved.notes, program_weeks: saved.program_weeks, ends: !!saved.weeks } : madeOn
      const { name, notes, program_weeks, ends } = { ...now, ...edit }
      const body: TemplateInput = { name, notes, program_weeks: withNotes(program_weeks), weeks: ends ? program_weeks.length : null }
      if (!saved) return (await api.post<ProgramTemplate>('/coach/templates/', { ...body, id })).data
      // The weeks are one whole: edited on an older copy of them, they are refused (409), not merged.
      const stale = !!edit.program_weeks && JSON.stringify(now.program_weeks) !== JSON.stringify(madeOn.program_weeks)
      const revision = stale ? madeOn.revision ?? '2000-01-01T00:00:00Z' : saved.updated_at
      return (await api.put<ProgramTemplate>(`/coach/templates/${id}/`, { ...body, revision })).data
    },
    onSuccess: (template) => qc.setQueryData<ProgramTemplate[]>(TEMPLATES, (list = []) =>
      (list.some((x) => x.id === template.id) ? list.map((x) => (x.id === template.id ? template : x)) : [...list, template])),
    onError: () => qc.invalidateQueries({ queryKey: TEMPLATES }),
  })
}

/** An independent copy, e.g. to change it for one client. The ID is kept across a retry. */
export function useCopyTemplate() {
  const qc = useQueryClient()
  return useMutation({
    meta: { success: 'desk.toast.templateCopied' },
    networkMode: 'always',
    mutationFn: async ({ source, id, name }: { source: string; id: string; name: string }) =>
      (await api.post<ProgramTemplate>(`/coach/templates/${source}/copy/`, { id, name })).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: TEMPLATES }),
  })
}

export function useRestoreTemplate() {
  const qc = useQueryClient()
  return useMutation({
    networkMode: 'always',
    mutationFn: async (id: string) => api.post(`/coach/templates/${id}/restore/`),
    onSuccess: () => qc.invalidateQueries({ queryKey: TEMPLATES }),
  })
}

export function useArchiveTemplate() {
  const qc = useQueryClient()
  return useMutation({
    networkMode: 'always',
    mutationFn: async (id: string) => api.delete(`/coach/templates/${id}/`),
    onSuccess: () => qc.invalidateQueries({ queryKey: TEMPLATES }),
  })
}

export interface AssignResult {
  results: { connection_id: string; client_id?: string; name?: string; ok: boolean; error?: string }[]
}

export function useAssignTemplate() {
  const qc = useQueryClient()
  return useMutation({
    networkMode: 'always',
    mutationFn: async ({ templateId, ...body }: { templateId: string; connection_ids: string[]; start_date: string; reason: string; request_id: string }) =>
      (await api.post<AssignResult>(`/coach/templates/${templateId}/assign/`, body)).data,
    onSuccess: () => Promise.all([
      qc.invalidateQueries({ queryKey: ['coach-client-plan'] }),
      qc.invalidateQueries({ queryKey: ['coach-board'] }),
      qc.invalidateQueries({ queryKey: ['coach-tasks'] }),
      qc.invalidateQueries({ queryKey: ['coach-client'] }),
    ]),
  })
}

export function useClientPlan(clientId: string) {
  return useQuery({
    queryKey: planKey(clientId),
    queryFn: async () => (await api.get<ClientPlanResponse>(`/coach/clients/${clientId}/plan/`, { params: { sequential: 1 } })).data,
    retry: false,
    // Notice a revoked collaboration while the screen is open.
    refetchInterval: 30_000,
  })
}

export function useSavePlanVersion(clientId: string) {
  const qc = useQueryClient()
  return useMutation({
    meta: { success: 'toast.planSaved' },
    networkMode: 'always',
    mutationFn: async (body: PlanVersionInput) => (await api.post<ClientPlanResponse>(`/coach/clients/${clientId}/plan/versions/`, body, { params: { sequential: 1 } })).data,
    onSuccess: (plan) => {
      qc.setQueryData(planKey(clientId), plan)
      return Promise.all([
        qc.invalidateQueries({ queryKey: ['coach-client', clientId] }), qc.invalidateQueries({ queryKey: planKey(clientId) }),
        qc.invalidateQueries({ queryKey: ['coach-board'] }), qc.invalidateQueries({ queryKey: ['coach-tasks'] }),
      ])
    },
  })
}

/** Cancels a single future version in the collaboration displayed on screen. */
export function useCancelUpcomingPlan(clientId: string) {
  const qc = useQueryClient()
  return useMutation({
    meta: { success: 'toast.planCancelled' },
    mutationFn: async ({ versionId, connectionId }: { versionId: string; connectionId: string }) =>
      (await api.post<ClientPlanResponse>(`/coach/clients/${clientId}/plan/versions/${versionId}/cancel/`, { connection_id: connectionId })).data,
    onSuccess: (plan) => {
      qc.setQueryData(planKey(clientId), plan)
      return Promise.all([
        qc.invalidateQueries({ queryKey: planKey(clientId) }),
        qc.invalidateQueries({ queryKey: ['coach-client', clientId] }),
        qc.invalidateQueries({ queryKey: ['coach-board'] }),
      ])
    },
    onError: () => qc.invalidateQueries({ queryKey: planKey(clientId) }),
  })
}

/** The client's plan from his coach (null without one). */
export function useMyPlan(enabled: boolean, live = false) {
  return useQuery({
    queryKey: MY_PLAN,
    // Without a plan the server answers with an empty body, which arrives as ''.
    queryFn: async () => (await api.get<ClientPlan | ''>('/coach/plan/', { params: { sequential: 1 } })).data || null,
    enabled,
    staleTime: 60_000,
    ...(live ? { refetchOnMount: 'always' as const, refetchInterval: 30_000 } : {}),
  })
}

export function useSkipAssignedWeek() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (slot: { version_id: string; index: number }) =>
      (await api.post<ClientPlan>('/coach/plan/', { assigned_slot: slot })).data,
    onSuccess: (plan) => qc.setQueryData(MY_PLAN, plan),
    onError: () => qc.invalidateQueries({ queryKey: MY_PLAN }),
  })
}

export interface AssignedWeek {
  week: number
  revision?: string
  days: (PlanVersion['days'][number] & { editable?: boolean; occurrence_date?: string | null })[]
}

export function useMyAssignedWeek(version: string, week: number, enabled: boolean) {
  return useQuery({
    queryKey: [...MY_PLAN, 'week', version, week],
    queryFn: async () => (await api.get<AssignedWeek>(`/coach/plan/${version}/weeks/${week}/`, { params: { sequential: 1 } })).data,
    enabled, retry: false, refetchOnMount: 'always', refetchInterval: 30_000,
  })
}

export function useClientAssignedWeek(clientId: string, version: string, week: number, enabled: boolean) {
  return useQuery({
    queryKey: [...planKey(clientId), 'week', version, week],
    queryFn: async () => (await api.get<AssignedWeek & { access: ServerAccess }>(`/coach/clients/${clientId}/plan/${version}/weeks/${week}/`, { params: { sequential: 1 } })).data,
    enabled, retry: false, refetchOnMount: 'always', refetchInterval: 30_000,
  })
}

export interface AssignedEditInput {
  connection_id: string
  revision: string
  request_id: string
  scope: 'once' | 'onward' | 'future'
  exercise_index: number
  exercise_id: string
  replacement_id?: string
  sets: PlanSet[]
  confirm_legacy: boolean
  occurrence_date?: string
}

export function useEditAssignedWorkout(clientId: string, version: string, week: number, weekday: Weekday) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (body: AssignedEditInput) => (await api.post<ClientPlanResponse>(`/coach/clients/${clientId}/plan/${version}/weeks/${week}/days/${weekday}/edit/`, body, { params: { sequential: 1 } })).data,
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: planKey(clientId) }), qc.invalidateQueries({ queryKey: ['coach-client', clientId] })])
    },
    onError: () => qc.invalidateQueries({ queryKey: planKey(clientId) }),
  })
}
