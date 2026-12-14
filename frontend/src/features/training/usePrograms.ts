import { useQuery, useQueryClient } from '@tanstack/react-query'
import axios from 'axios'

import i18n from '../../i18n'
import { api, type AuthScope, type ScopedRequestConfig } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { tokens } from '../../lib/tokens'
import { uuid } from '../../lib/uuid'
import type { Routine } from './api'
import { firstImportRoutines, type Program } from './programs'

/** The suggested programs, the profile's match first. */
export function usePrograms(enabled = true) {
  return useQuery({
    queryKey: ['programs', i18n.language],
    queryFn: async () => (await api.get<Program[]>('/training/programs/')).data,
    staleTime: 60 * 60_000,
    enabled,
  })
}

/** Twelve independent expert workout templates, separate from six programs. */
export function useSuggestedWorkouts() {
  return useQuery({
    queryKey: ['suggested-workouts', i18n.language],
    queryFn: async () => (await api.get<Program[]>('/training/suggested-workouts/')).data,
    staleTime: 60 * 60_000,
  })
}

/**
 * A suggested workout among the athlete's own, if it was added before: by the ID of its first
 * import, which survives a new name and another app language, else (later copies) by name.
 */
export function ownCopy(program: Program, index: number, routines: Routine[] | undefined, firstImportId: string | undefined): Routine | undefined {
  return routines?.find((r) => r.id === firstImportId)
    ?? routines?.find((r) => r.program_key === program.key && r.name === program.routines[index].name)
}

/** The first-import IDs of every suggested workout: program key -> IDs in the program's order. */
export function useFirstImportIds(catalog?: Program[]) {
  const { me } = useAuth()
  const { data: programData } = usePrograms(catalog === undefined)
  const programs = catalog ?? programData
  return useQuery({
    queryKey: ['first-import-ids', me?.id, programs?.map((p) => p.key)],
    queryFn: async () => Object.fromEntries(await Promise.all(
      programs!.map(async (p) => [p.key, (await firstImportRoutines(p, me!.id)).map((r) => r.id!)] as const),
    )),
    enabled: !!me && !!programs,
    staleTime: Infinity,
  })
}

/** `ownCopy` for the screens, for every suggested workout. */
export function useOwnCopies(routines: Routine[] | undefined, catalog?: Program[]) {
  const ids = useFirstImportIds(catalog)
  return (program: Program, index: number) => ownCopy(program, index, routines, ids.data?.[program.key]?.[index])
}

/**
 * Adds one suggested workout to the athlete's own and returns it. One that is already there is
 * used as it is (with the athlete's edits), never copied twice.
 */
export function useAddSuggested() {
  const qc = useQueryClient()
  const { me } = useAuth()
  return async (program: Program, index: number): Promise<Routine> => {
    const scope: AuthScope = { ownerId: me!.id, session: tokens.session() }
    const config: ScopedRequestConfig = { __pomakScope: scope }
    // The same ID as a first import of the whole program, so both lead to one copy.
    const body = (await firstImportRoutines(program, scope.ownerId))[index]
    const find = async () => ownCopy(program, index, (await api.get<Routine[]>('/training/routines/', config)).data, body.id)
    const existing = await find()
    if (existing) return existing
    const create = async (id: string) => (await api.post<Routine>('/training/routines/?create_only=1', { ...body, id }, config)).data
    let added: Routine
    try {
      added = await create(body.id!)
    } catch (error) {
      if (!axios.isAxiosError(error) || error.response?.status !== 412) throw error
      // Added meanwhile by another tab, or added once and deleted since: then a new copy.
      added = (await find()) ?? (await create(uuid()))
    }
    await qc.invalidateQueries({ queryKey: ['routines'] })
    return added
  }
}
