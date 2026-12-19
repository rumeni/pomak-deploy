import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '../../lib/api'
import { withNotes, type MyProgram } from './myProgram'
import { SCHEDULE_KEY, type Schedule } from './schedule'

const KEY = ['my-program']

/** The athlete's own program, or null when there is none. */
export function useMyProgram(enabled = true) {
  return useQuery({
    queryKey: KEY,
    queryFn: async () => (await api.get<{ program: MyProgram | null }>('/training/program/')).data.program,
    enabled,
    staleTime: 60_000,
    refetchOnMount: 'always',
  })
}

/**
 * Saves the whole program. The revision it was loaded with goes along: the server refuses an
 * edit of an older copy (409), and the current one is loaded again.
 */
export function useSaveMyProgram() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (program: MyProgram) =>
      (await api.put<{ program: MyProgram }>('/training/program/', { ...program, weeks: withNotes(program.weeks), revision: program.revision ?? null })).data.program,
    onSuccess: (program) => qc.setQueryData(KEY, program),
    onError: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}

export function useDeleteMyProgram() {
  const qc = useQueryClient()
  return useMutation({
    meta: { success: 'toast.programDeleted' },
    mutationFn: async () => api.delete('/training/program/'),
    onSuccess: () => {
      // The server clears the older weekly schedule too; a cached one must not become week 1 again.
      qc.setQueryData<Schedule>(SCHEDULE_KEY, { days: [] })
      qc.setQueryData(KEY, null)
    },
  })
}

export function useSkipMyProgramWeek() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (slot: NonNullable<MyProgram['next_slot']>) =>
      (await api.post<{ program: MyProgram }>('/training/program/', { next_slot: slot })).data.program,
    onSuccess: (program) => qc.setQueryData(KEY, program),
    onError: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}
