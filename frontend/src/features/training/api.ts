import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'

import i18n from '../../i18n'
import { api } from '../../lib/api'

export type Equipment = 'barbell' | 'dumbbell' | 'machine' | 'cable' | 'bodyweight' | 'kettlebell' | 'band' | 'other'
export type MeasurementType =
  | 'weight_reps'
  | 'bodyweight_reps'
  | 'weighted_bodyweight'
  | 'assisted_bodyweight'
  | 'duration'
  | 'distance_duration'
export type Muscle =
  | 'chest'
  | 'back'
  | 'shoulders'
  | 'biceps'
  | 'triceps'
  | 'legs'
  | 'glutes'
  | 'core'
  | 'full_body'
  | 'cardio'
export type SetType = 'warmup' | 'working'

export interface Exercise {
  id: string
  /** Samo zajednička biblioteka; po njemu se nalazi crtež vežbe. Nema ga u treninzima sačuvanim na telefonu pre 1.8. */
  slug?: string | null
  name: string
  aliases: string
  equipment: Equipment
  measurement: MeasurementType
  load_mode: 'total' | 'per_side'
  /** Done one side at a time: reps (or time) entered per side, shown "10 + 10". Missing before T6. */
  unilateral?: boolean
  muscle: Muscle
  kal_categories?: { muscle: Muscle; focus: string; joint: string }[]
  instructions: string
  is_custom: boolean
  /** The client's copy of a coach's private exercise: that coach's name. Empty or missing otherwise. */
  coach_name?: string
}

export interface RoutineSet {
  set_type: SetType
  reps_min: number | null
  reps_max: number | null
  weight_kg: string | null
  duration_seconds: number | null
  distance_m: number | null
  /** Target intensity; missing in routines saved before RPE existed. */
  rpe?: string | null
}

export interface RoutineExercise {
  exercise: Exercise
  rest_seconds: number | null
  notes: string
  /** Exercises next to each other with the same number are a superset (see supersets.ts). Missing before T6. */
  superset?: number | null
  sets: RoutineSet[]
}

export interface Routine {
  id: string
  name: string
  notes: string
  program_key?: string
  /** Exact occurrence in an assigned sequential program, stored in the finished snapshot. */
  assigned_slot?: { version_id: string; index: number }
  personal_slot?: { program_id: string; starts_on: string; week: number; weekday: number; cycle: number }
  /** Set by the athlete's current coach: it can be trained and copied, not changed. */
  from_coach?: boolean
  exercises: RoutineExercise[]
  created_at: string
  updated_at: string
}

export interface RoutinePayload {
  id?: string
  /** Server updated_at that the editor originally loaded; reject conflicting PUTs. */
  revision?: string
  name: string
  notes: string
  program_key?: string
  exercises: (Omit<RoutineExercise, 'exercise'> & { exercise_id: string })[]
}

export type NewExercise = Pick<Exercise, 'name' | 'equipment' | 'measurement' | 'muscle' | 'load_mode' | 'unilateral'> & { id?: string }

export function useExercises(q: string, muscle: Muscle | '', focus = '', joint = '') {
  return useQuery({
    // Nazivi vežbi zavise od jezika, pa je jezik deo ključa keša.
    queryKey: ['exercises', i18n.language, q, muscle, focus, joint],
    queryFn: async () =>
      (await api.get<Exercise[]>('/training/exercises/', { params: { q: q || undefined, muscle: muscle || undefined, focus: focus || undefined, joint: joint || undefined } })).data,
    staleTime: 5 * 60_000,
  })
}

export function useCreateExercise() {
  const queryClient = useQueryClient()
  return useMutation({
    meta: { success: 'toast.exerciseCreated' },
    mutationFn: async (body: NewExercise) => (await api.post<Exercise>('/training/exercises/', body)).data,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['exercises'] }),
  })
}

export function useRoutines(live = false) {
  return useQuery({
    queryKey: ['routines'],
    queryFn: async () => (await api.get<Routine[]>('/training/routines/')).data,
    ...(live ? { refetchOnMount: 'always' as const, refetchInterval: 30_000 } : {}),
  })
}

export function useRoutine(id: string | undefined) {
  return useQuery({
    queryKey: ['routines', id],
    queryFn: async () => (await api.get<Routine>(`/training/routines/${id}/`)).data,
    enabled: !!id,
  })
}

export function useSaveRoutine() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ isNew, body }: { isNew: boolean; body: RoutinePayload }) =>
      isNew
        ? (await api.post<Routine>('/training/routines/', body)).data
        : (await api.put<Routine>(`/training/routines/${body.id}/`, body)).data,
    onSuccess: (routine) => {
      queryClient.setQueryData(['routines', routine.id], routine)
      return queryClient.invalidateQueries({ queryKey: ['routines'], exact: true })
    },
  })
}

export function useDeleteRoutine() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => api.delete(`/training/routines/${id}/`),
    onSuccess: () => refreshRoutines(queryClient),
  })
}

/** Undo of a deletion: the workout comes back as it was, also on the days it was planned for. */
export function useRestoreRoutine() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => api.post(`/training/routines/${id}/restore/`),
    onSuccess: () => refreshRoutines(queryClient),
  })
}

/** The programs (one's own and a coach's for clients) and the weekly schedule leave out the days of a deleted workout. */
function refreshRoutines(queryClient: QueryClient) {
  return Promise.all([['routines'], ['my-program'], ['training-schedule'], ['coach-templates']].map((queryKey) => queryClient.invalidateQueries({ queryKey })))
}

export function useDuplicateRoutine() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => (await api.post<Routine>(`/training/routines/${id}/duplicate/`)).data,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['routines'] }),
  })
}
