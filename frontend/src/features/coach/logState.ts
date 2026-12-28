export type LoggedDay = { date: string; status: string | null; entries: number }
export type LogState = 'complete' | 'partial' | 'none' | 'future'

/** What is known of a day: finished by the client, something logged, nothing logged, or yet to come. */
export function logState(day: LoggedDay, today: string): LogState {
  if (day.status === 'complete') return 'complete'
  if (day.entries > 0) return 'partial'
  return day.date > today ? 'future' : 'none'
}
