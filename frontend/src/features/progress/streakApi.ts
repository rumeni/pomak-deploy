import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '../../lib/api'
import { athleteToday, type StreakSummary } from './streakModel'

const STREAK = ['progress', 'streak']

/** The weekly goal and streak, by the athlete's own date. Refreshed with the other progress data
 * after a workout is sent, edited or deleted (the ['progress'] queries). */
export function useStreak(enabled = true) {
  const today = athleteToday()
  return useQuery({
    queryKey: [...STREAK, today],
    queryFn: async () => (await api.get<StreakSummary>('/progress/streak/', { params: { today } })).data,
    enabled,
  })
}

function useStreakChange<T>(send: (today: string, value: T) => Promise<StreakSummary>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (value: T) => send(athleteToday(), value),
    onSuccess: (summary) => qc.setQueryData([...STREAK, summary.today], summary),
    onSettled: () => Promise.all([
      qc.invalidateQueries({ queryKey: STREAK }),
      // The goal also shows in the goals list and the week overview.
      qc.invalidateQueries({ queryKey: ['goals'] }),
      qc.invalidateQueries({ queryKey: ['week'] }),
    ]),
  })
}

/** Set or change the weekly goal: applies from this week, earlier weeks keep theirs. */
export function useSetWeeklyGoal() {
  return useStreakChange<number>(async (today, target) => (await api.put<StreakSummary>('/progress/weekly-goal/', { target, today })).data)
}

export function useStopWeeklyGoal() {
  return useStreakChange<void>(async (today) => (await api.delete<StreakSummary>('/progress/weekly-goal/', { params: { today } })).data)
}
