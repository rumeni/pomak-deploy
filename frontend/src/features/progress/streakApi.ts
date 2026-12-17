import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api, scopeIsCurrent, type AuthScope, type ScopedRequestConfig } from '../../lib/api'
import { getCurrentUserId } from '../../lib/currentUser'
import { tokens } from '../../lib/tokens'
import { athleteToday, type StreakSummary } from './streakModel'

export const STREAK = ['progress', 'streak']

function currentScope(): AuthScope | null {
  const ownerId = getCurrentUserId()
  const session = tokens.session()
  return ownerId && session.id ? { ownerId, session } : null
}

function streakKey(scope: AuthScope, today: string) {
  return [...STREAK, scope.ownerId, scope.session.id, today]
}

function assertCurrent(scope: AuthScope): void {
  if (!scopeIsCurrent(scope)) throw new Error('Authentication changed during weekly goal request')
}

/** Scoped by both account and login, while retaining the shared progress invalidation prefix. */
export function useStreak(enabled = true) {
  const today = athleteToday()
  const scope = currentScope()
  return useQuery({
    queryKey: scope ? streakKey(scope, today) : [...STREAK, null, null, today],
    queryFn: async ({ signal }) => {
      if (!scope) throw new Error('No active session')
      // The interceptor verifies the initiating scope after bootstrapping any missing JWT.
      const config: ScopedRequestConfig = { params: { today }, signal, __pomakScope: scope }
      const { data } = await api.get<StreakSummary>('/progress/streak/', config)
      assertCurrent(scope)
      return data
    },
    enabled: enabled && !!scope,
  })
}

function useStreakChange<T>(success: string, send: (today: string, value: T, scope: AuthScope) => Promise<StreakSummary>) {
  const qc = useQueryClient()
  const scope = currentScope()
  const mutation = useMutation({
    meta: { success },
    mutationFn: async ({ value, scope: initiatingScope, today }: { value: T; scope: AuthScope | null; today: string }) => {
      if (!initiatingScope) throw new Error('No active session')
      const summary = await send(today, value, initiatingScope)
      assertCurrent(initiatingScope)
      return summary
    },
    onSuccess: (summary, { scope: initiatingScope }) => {
      if (initiatingScope && scopeIsCurrent(initiatingScope)) {
        qc.setQueryData(streakKey(initiatingScope, summary.today), summary)
      }
    },
    onSettled: (_summary, _error, { scope: initiatingScope }) => {
      if (!initiatingScope || !scopeIsCurrent(initiatingScope)) return
      return Promise.all([
        qc.invalidateQueries({ queryKey: STREAK }),
        qc.invalidateQueries({ queryKey: ['goals'] }),
        qc.invalidateQueries({ queryKey: ['week'] }),
      ])
    },
  })
  // Freeze the scope and date in mutation variables, including requests paused offline.
  const variables = (value: T) => ({ value, scope, today: athleteToday() })
  return {
    ...mutation,
    mutate: (value: T) => mutation.mutate(variables(value)),
    mutateAsync: (value: T) => mutation.mutateAsync(variables(value)),
  }
}

/** Set or change the weekly goal: applies from this week, earlier weeks keep theirs. */
export function useSetWeeklyGoal() {
  return useStreakChange<number>('toast.weeklyGoalSaved', async (today, target, scope) => {
    const config: ScopedRequestConfig = { __pomakScope: scope }
    return (await api.put<StreakSummary>('/progress/weekly-goal/', { target, today }, config)).data
  })
}

export function useStopWeeklyGoal() {
  return useStreakChange<void>('toast.weeklyGoalStopped', async (today, _value, scope) => {
    const config: ScopedRequestConfig = { params: { today }, __pomakScope: scope }
    return (await api.delete<StreakSummary>('/progress/weekly-goal/', config)).data
  })
}
