import { useQuery } from '@tanstack/react-query'

import i18n from '../../i18n'
import { api, type ScopedRequestConfig } from '../../lib/api'
import { tokens } from '../../lib/tokens'
import type { AthleteWeek } from '../coach/weeklyNutrition'

/** The week's nutrition plan from the coach, or null: without one the server's empty body arrives as ''. */
export function useCoachWeek(ownerId: string | undefined, monday: string, enabled: boolean) {
  const scope = { ownerId: ownerId ?? '', session: tokens.session() }
  const config: ScopedRequestConfig = { __pomakScope: scope }
  return useQuery({
    queryKey: ['my-weekly-nutrition', ownerId, scope.session.id, monday, i18n.language],
    queryFn: async () => (await api.get<AthleteWeek | null>(`/coach/nutrition-weeks/${monday}/`, config)).data || null,
    enabled: enabled && !!ownerId, retry: false, staleTime: 0, refetchInterval: 30_000,
  })
}
