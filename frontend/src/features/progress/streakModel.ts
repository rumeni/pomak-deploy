import type { OutboxRow } from '../../lib/db'
import { toISODate } from '../../lib/format'

export interface StreakWeekDay { date: string; count: number }

export interface StreakSummary {
  today: string
  completed_longest?: number
  session_days?: Record<string, string>
  goal: { id: string; target: number; start_date: string } | null
  suggested_target: number | null
  week: {
    week_start: string
    week_end: string
    count: number
    target: number | null
    met: boolean
    remaining: number | null
    days_left: number
    days: StreakWeekDay[]
    session_ids: string[]
  }
  streak: { current: number; longest: number; includes_this_week: boolean }
  history: { week_start: string; count: number; target: number | null; met: boolean; current: boolean }[]
  goals: { target: number; start_date: string; closed_on: string | null; status: string }[]
}

/** The athlete's own calendar date: what the server counts the week by. */
export function athleteToday(now = new Date()): string {
  return toISODate(now)
}

/** The day a workout counts on: its own clock when the app saved one, else this device's. */
export function workoutDay(startedAt: string, offsetMinutes?: number | null): string {
  const start = new Date(startedAt)
  if (offsetMinutes == null) {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Belgrade', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(start)
    const value = (type: string) => parts.find((part) => part.type === type)?.value
    return `${value('year')}-${value('month')}-${value('day')}`
  }
  const shifted = new Date(start.getTime() + offsetMinutes * 60_000)
  return shifted.toISOString().slice(0, 10)
}

/** This device's offset east of UTC at a moment, as the server stores it with the workout. */
export function utcOffsetAt(iso: string): number {
  return -new Date(iso).getTimezoneOffset()
}

/**
 * The server's week plus what this device still has to send: a workout waiting offline counts
 * at once, one being deleted offline stops counting, and none is counted twice.
 */
export function withPending(summary: StreakSummary, outbox: OutboxRow[]): StreakSummary {
  const { week } = summary
  const sent = new Set(week.session_ids)
  const days = new Map(week.days.map((d) => [d.date, d.count]))
  let count = week.count
  let changed = false
  const ids = new Set(sent)
  const sessionDays = { ...summary.session_days }
  for (const row of outbox) {
    const day = sessionDays[row.id] ?? workoutDay(row.payload.started_at, row.payload.utc_offset_minutes)
    if (!days.has(day)) continue
    if (row.deleteRequested) {
      if (ids.delete(row.id)) { count -= 1; days.set(day, Math.max(0, (days.get(day) ?? 1) - 1)); delete sessionDays[row.id]; changed = true }
    } else if (!row.error && !ids.has(row.id) && row.payload.exercises.some((e) => e.sets.length > 0)) {
      ids.add(row.id)
      sessionDays[row.id] = day
      count += 1
      days.set(day, (days.get(day) ?? 0) + 1)
      changed = true
    }
  }
  if (!changed) return summary
  const target = week.target
  const met = target !== null && count >= target
  const streak = { ...summary.streak }
  if (met !== week.met) {
    streak.current += met ? 1 : -1
    streak.includes_this_week = met
    streak.longest = Math.max(summary.completed_longest ?? streak.longest, streak.current)
  }
  return {
    ...summary,
    session_days: sessionDays,
    history: [{ week_start: week.week_start, count, target, met, current: true }, ...summary.history.filter((w) => !w.current)].slice(0, 26),
    week: {
      ...week, count, met, remaining: target === null ? null : Math.max(0, target - count),
      days: week.days.map((d) => ({ ...d, count: days.get(d.date) ?? 0 })), session_ids: [...ids],
    },
    streak,
  }
}

export type StreakMessage = { key: string; values?: Record<string, number> }

/** One calm sentence about the week: encouraging, never blaming. */
export function streakMessage(summary: StreakSummary): StreakMessage | null {
  const { week, streak } = summary
  if (week.target === null) return null
  if (week.met) {
    return streak.current >= 2 ? { key: 'streak.msg.metStreak', values: { count: streak.current } } : { key: 'streak.msg.met' }
  }
  const remaining = week.remaining ?? 0
  // Today still counts, so the days left include it.
  if (remaining > week.days_left + 1) return { key: 'streak.msg.everyWorkout' }
  if (streak.current > 0) return { key: 'streak.msg.keepGoing', values: { count: remaining, weeks: streak.current } }
  return { key: 'streak.msg.remaining', values: { count: remaining } }
}

const CELEBRATED = 'pomak.streakCelebrated'

/** True once per account and week: the moment the goal is reached is marked a single time. */
export function firstTimeMet(userId: string, weekStart: string): boolean {
  try {
    const key = `${CELEBRATED}.${userId}`
    if (localStorage.getItem(key) === weekStart) return false
    localStorage.setItem(key, weekStart)
    return true
  } catch {
    return false
  }
}
