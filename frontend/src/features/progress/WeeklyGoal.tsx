import { Capacitor } from '@capacitor/core'
import { Haptics, ImpactStyle } from '@capacitor/haptics'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router-dom'

import { BottomSheet } from '../../components/BottomSheet'
import { Button, Card, FormError } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { formatShortDate, fromISODate, getFormatLocale } from '../../lib/format'
import { usePendingSessions } from '../workout/outbox'
import { useSetWeeklyGoal, useStopWeeklyGoal, useStreak } from './streakApi'
import { firstTimeMet, streakMessage, withPending, type StreakSummary } from './streakModel'

const MIN = 1
const MAX = 14

/** The server's summary with this device's unsent workouts merged in. */
function useWeeklyStreak(ownerId: string | undefined) {
  const query = useStreak(!!ownerId)
  const pending = usePendingSessions(ownerId)
  const data = query.data ? withPending(query.data, pending ?? []) : undefined
  return { ...query, data }
}

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
}

/** The moment this week's goal is reached: one short tap on the phone, once per week, never with reduced motion. */
function useGoalReachedFeedback(ownerId: string | undefined, summary: StreakSummary | undefined) {
  const met = !!summary?.week.met
  const weekStart = summary?.week.week_start
  useEffect(() => {
    if (!ownerId || !met || !weekStart || !firstTimeMet(ownerId, weekStart)) return
    if (Capacitor.isNativePlatform() && !reducedMotion()) void Haptics.impact({ style: ImpactStyle.Light }).catch(() => undefined)
  }, [ownerId, met, weekStart])
}

/** Home: one line about the streak and this week's goal, leading to Progress; without a goal, a way to set one. */
export function StreakLine({ ownerId }: { ownerId: string | undefined }) {
  const { t } = useTranslation()
  const { data, isError } = useWeeklyStreak(ownerId)
  useGoalReachedFeedback(ownerId, data)
  if (isError || !data) return null
  const message = streakMessage(data)
  const line = 'flex min-h-14 items-center gap-3 rounded-3xl bg-card px-4 py-2 text-sm ring-1 ring-line/60 active:bg-brand-soft'
  if (!data.goal) {
    return (
      <Link to="/napredak#nedeljni-cilj" className={line}>
        <span className="min-w-0 flex-1 font-semibold">{t('streak.setPrompt')}</span>
        <span aria-hidden className="text-lg text-accent">›</span>
      </Link>
    )
  }
  return (
    <Link to="/napredak" className={line}>
      <StreakBadge weeks={data.streak.current} />
      <span className="min-w-0 flex-1" aria-live="polite">{message ? t(message.key, message.values) : t('streak.perWeek', { count: data.goal.target })}</span>
      <span aria-hidden className="text-lg text-accent">›</span>
    </Link>
  )
}

/**
 * Today's week as a tile: workouts against the weekly goal and Monday to Sunday as small bars
 * (a tall bar for a day with a workout). Without a goal it invites to set one.
 */
export function WeekTile({ ownerId }: { ownerId: string | undefined }) {
  const { t } = useTranslation()
  const { data, isError, refetch, isFetching } = useWeeklyStreak(ownerId)
  useGoalReachedFeedback(ownerId, data)
  if (!data && isError) {
    return (
      <div className="app-card flex min-w-0 flex-col justify-between gap-2 !p-4" role="alert">
        <span className="text-sm font-medium text-muted">{t('progress.thisWeek')}</span>
        <span className="text-xs text-muted">{t('errors.loadFailed')}</span>
        <button type="button" onClick={() => void refetch()} disabled={isFetching}
          className="min-h-9 self-start rounded-full bg-brand-soft px-3.5 text-sm font-semibold text-brand-dark disabled:opacity-60">
          {t('common.retry')}
        </button>
      </div>
    )
  }
  if (!data) {
    return (
      <div className="app-card flex min-w-0 flex-col gap-3 !p-4" aria-busy="true" aria-label={t('common.loading')}>
        <span className="h-3.5 w-24 animate-pulse rounded-full bg-brand-soft" />
        <span className="h-8 w-16 animate-pulse rounded-lg bg-brand-soft" />
        <span className="mt-auto h-10 animate-pulse rounded-lg bg-brand-soft" />
      </div>
    )
  }
  const weekday = new Intl.DateTimeFormat(getFormatLocale(), { weekday: 'narrow' })
  const long = new Intl.DateTimeFormat(getFormatLocale(), { weekday: 'long' })
  const target = data.goal ? data.week.target : null
  return (
    <Link to={data.goal ? '/napredak' : '/napredak#nedeljni-cilj'} className="app-card flex min-w-0 flex-col !p-4 active:scale-[.99]" aria-label={t('progress.thisWeek')}>
      <span className="flex items-center justify-between gap-2">
        <span className="truncate text-sm font-medium text-muted">{t('progress.thisWeek')}</span>
        {data.streak.current > 0 && (
          <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold text-brand-dark" title={t('streak.currentLabel')}>
            <svg aria-hidden viewBox="0 0 24 24" className="size-3.5" fill="currentColor"><path d="M12 2c1 3.5-1.5 5-1.5 7.5 0 1.4 1 2.5 2.3 2.5 1.6 0 2.4-1.4 2.2-3 2.3 1.6 3.5 4.1 3.5 6.5A6.5 6.5 0 0 1 12 22a6.5 6.5 0 0 1-6.5-6.5C5.5 10 12 7.5 12 2Z"/></svg>
            {t('streak.weeksShort', { count: data.streak.current })}
          </span>
        )}
      </span>
      <span className="mt-2 flex items-baseline gap-1.5">
        <span className="font-display text-4xl leading-none tabular-nums">{data.week.count}{target ? <span className="text-muted">/{target}</span> : null}</span>
        <span className="text-sm text-muted">{t('progress.tileWorkouts')}</span>
      </span>
      {!data.goal && <span className="mt-1 text-xs font-semibold text-brand-dark">{t('streak.setShort')}</span>}
      <ol className="mt-auto grid grid-cols-7 gap-1 pt-3" aria-label={t('streak.daysLabel')}>
        {data.week.days.map((day) => {
          const date = fromISODate(day.date)
          const today = day.date === data.today
          const future = day.date > data.today
          return (
            <li key={day.date} className="flex flex-col items-center gap-1"
              aria-label={`${long.format(date)}: ${day.count ? t('streak.dayDone', { count: day.count }) : future ? t('streak.dayAhead') : t('streak.dayRest')}`}>
              <span aria-hidden className="flex h-10 w-full items-end">
                <span className={`block w-full rounded-md ${day.count ? 'h-full bg-accent' : today ? 'h-full border-2 border-dashed border-accent/60' : 'h-2 bg-brand-soft'}`} />
              </span>
              <span aria-hidden className={`text-[11px] ${today ? 'font-bold text-ink' : 'text-muted'}`}>{weekday.format(date)}</span>
            </li>
          )
        })}
      </ol>
    </Link>
  )
}

function StreakBadge({ weeks }: { weeks: number }) {
  const { t } = useTranslation()
  if (!weeks) return null
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-brand-soft px-2.5 py-1 text-sm font-semibold text-brand-dark" title={t('streak.currentLabel')}>
      <svg aria-hidden viewBox="0 0 24 24" className="size-4" fill="currentColor"><path d="M12 2c1 3.5-1.5 5-1.5 7.5 0 1.4 1 2.5 2.3 2.5 1.6 0 2.4-1.4 2.2-3 2.3 1.6 3.5 4.1 3.5 6.5A6.5 6.5 0 0 1 12 22a6.5 6.5 0 0 1-6.5-6.5C5.5 10 12 7.5 12 2Z"/></svg>
      {t('streak.weeks', { count: weeks })}
    </span>
  )
}

/** Monday to Sunday on the athlete's calendar: a filled dot for a day with a workout. */
export function WeekDays({ summary }: { summary: StreakSummary }) {
  const { t } = useTranslation()
  const weekday = new Intl.DateTimeFormat(getFormatLocale(), { weekday: 'narrow' })
  const long = new Intl.DateTimeFormat(getFormatLocale(), { weekday: 'long' })
  return (
    <ol className="grid grid-cols-7 gap-1.5" aria-label={t('streak.daysLabel')}>
      {summary.week.days.map((day) => {
        const date = fromISODate(day.date)
        const today = day.date === summary.today
        const future = day.date > summary.today
        return (
          <li key={day.date} className="flex flex-col items-center gap-1 text-xs text-muted"
            aria-label={`${long.format(date)}: ${day.count ? t('streak.dayDone', { count: day.count }) : future ? t('streak.dayAhead') : t('streak.dayRest')}`}>
            <span aria-hidden className={`grid size-8 place-items-center rounded-full text-[11px] font-bold ${
              day.count ? 'bg-accent text-white' : future ? 'border border-dashed border-line' : 'bg-line/70'} ${today ? 'ring-2 ring-ink ring-offset-2 ring-offset-card' : ''}`}>
              {day.count > 1 ? day.count : ''}
            </span>
            <span aria-hidden className={today ? 'font-bold text-ink' : ''}>{weekday.format(date)}</span>
          </li>
        )
      })}
    </ol>
  )
}

function Stepper({ value, onChange, label }: { value: number; onChange: (value: number) => void; label: string }) {
  const { t } = useTranslation()
  const button = 'grid size-11 place-items-center rounded-full bg-surface text-xl font-bold ring-1 ring-line disabled:opacity-40'
  return (
    <div className="flex items-center gap-3" role="group" aria-label={label}>
      <button type="button" className={button} aria-label={t('streak.less')} disabled={value <= MIN} onClick={() => onChange(value - 1)}>−</button>
      <output className="min-w-16 text-center" aria-live="polite">
        <span className="block font-display text-2xl font-bold tabular-nums">{value}</span>
        <span className="block text-xs text-muted">{t('streak.perWeek', { count: value })}</span>
      </output>
      <button type="button" className={button} aria-label={t('streak.more')} disabled={value >= MAX} onClick={() => onChange(value + 1)}>+</button>
    </div>
  )
}

function SetGoal({ summary }: { summary: StreakSummary }) {
  const { t } = useTranslation()
  const save = useSetWeeklyGoal()
  const [value, setValue] = useState(summary.suggested_target ?? 3)
  return (
    <div className="mt-2 flex flex-col gap-3">
      <p className="text-sm text-muted">{t('streak.setIntro')}</p>
      {summary.week.count > 0 && <p className="text-sm">{t('streak.alreadyThisWeek', { count: summary.week.count })}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Stepper value={value} onChange={setValue} label={t('streak.target')} />
        <Button onClick={() => save.mutate(value)} disabled={save.isPending}>{save.isPending ? t('common.saving') : t('streak.set')}</Button>
      </div>
      <FormError message={save.error ? errorMessage(save.error) : null} />
    </div>
  )
}

/** Progress: the streak, this week against the goal and the weeks before; changing the goal in a panel. */
export function WeeklyStreakSection({ ownerId }: { ownerId: string | undefined }) {
  const { t } = useTranslation()
  const { data, isLoading, isError, error, refetch } = useWeeklyStreak(ownerId)
  useGoalReachedFeedback(ownerId, data)
  const { hash } = useLocation()
  const [changing, setChanging] = useState(false)
  const loaded = !!data
  useEffect(() => {
    // Opened from the home screen: bring the section into view once it is there.
    if (hash === '#nedeljni-cilj' && loaded) document.getElementById('nedeljni-cilj')?.scrollIntoView({ block: 'start' })
  }, [hash, loaded])
  return (
    <section id="nedeljni-cilj" className="scroll-mt-20" aria-labelledby="weekly-goal-title">
      {isLoading ? <div aria-busy="true" aria-label={t('common.loading')} className="h-48 animate-pulse rounded-3xl bg-card motion-reduce:animate-none" />
        : isError || !data ? (
          <Card><FormError message={errorMessage(error)} />
            <Button variant="secondary" className="mt-2 w-full" onClick={() => void refetch()}>{t('common.retry')}</Button></Card>
        ) : (
          <Card>
            {/* The goal sits under the title, so on a narrow phone nothing is squeezed into three lines. */}
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 id="weekly-goal-title" className="font-semibold">{t('streak.title')}</h2>
                {data.goal && <p className="text-sm text-muted">{t('streak.perWeek', { count: data.goal.target })}</p>}
              </div>
              {data.goal && (
                <button type="button" onClick={() => setChanging(true)} className="grid min-h-11 shrink-0 place-items-center">
                  <span className="whitespace-nowrap rounded-full bg-brand-soft px-3 py-1.5 text-sm font-semibold text-brand-dark">{t('streak.changeShort')}</span>
                </button>
              )}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <Stat label={t('streak.currentLabel')} value={t('streak.weeks', { count: data.streak.current })} />
              <Stat label={t('streak.longestLabel')} value={t('streak.weeks', { count: data.streak.longest })} />
            </div>
            {!data.goal && <SetGoal summary={data} />}
            <WeeksBars summary={data} />
            {changing && data.goal && (
              <BottomSheet label={t('streak.change')} title={t('streak.change')} onClose={() => setChanging(false)}>
                <ChangeGoal key={data.goal.id + data.goal.target} summary={data} onDone={() => setChanging(false)} />
                <GoalChanges summary={data} />
                <p className="mt-3 text-xs text-muted">{t('streak.rules')}</p>
              </BottomSheet>
            )}
          </Card>
        )}
    </section>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-surface p-3">
      <p className="text-xs font-semibold text-muted">{label}</p>
      <p className="mt-0.5 font-display text-xl font-bold tabular-nums">{value}</p>
    </div>
  )
}

function ChangeGoal({ summary, onDone }: { summary: StreakSummary; onDone: () => void }) {
  const { t } = useTranslation()
  const save = useSetWeeklyGoal()
  const stop = useStopWeeklyGoal()
  const current = summary.goal!.target
  const [value, setValue] = useState(current)
  const confirmStop = () => { if (window.confirm(t('streak.stopConfirm'))) stop.mutateAsync().then(onDone, () => undefined) }
  return (
    <div className="mt-2">
      <p className="text-xs text-muted">{t('streak.changeHint')}</p>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <Stepper value={value} onChange={setValue} label={t('streak.target')} />
        {value !== current && <Button onClick={() => save.mutateAsync(value).then(onDone, () => undefined)} disabled={save.isPending}>{save.isPending ? t('common.saving') : t('common.save')}</Button>}
      </div>
      <FormError message={save.error ? errorMessage(save.error) : stop.error ? errorMessage(stop.error) : null} />
      <Button variant="ghost" className="mt-2 w-full" onClick={confirmStop} disabled={stop.isPending}>{t('streak.stop')}</Button>
    </div>
  )
}

/** The weeks before, oldest on the left: one bar each, full when the goal was reached. */
function WeeksBars({ summary }: { summary: StreakSummary }) {
  const { t } = useTranslation()
  // The server lists the newest week first.
  const weeks = summary.history.slice(0, 12).reverse()
  if (weeks.length < 2) return null
  return (
    <div className="mt-4">
      <p className="text-xs font-semibold text-muted">{t('streak.lastWeeks', { count: weeks.length })}</p>
      <ol className="mt-2 flex h-14 items-end gap-1">
        {weeks.map((w) => {
          const share = w.target ? Math.min(1, w.count / w.target) : w.count ? 0.5 : 0
          const text = w.target === null ? t('streak.noGoalWeek', { count: w.count }) : `${w.count}/${w.target}${w.met ? ' ✓' : ''}`
          return (
            <li key={w.week_start} className="flex h-full flex-1 items-end" aria-label={`${formatShortDate(w.week_start)}: ${text}`} title={text}>
              <span className={`block w-full rounded-md ${w.met ? 'bg-accent' : w.count ? 'bg-accent/70' : 'bg-line'} ${w.current ? 'ring-2 ring-ink ring-offset-1 ring-offset-card' : ''}`}
                style={{ height: `${Math.max(8, Math.round(share * 100))}%` }} />
            </li>
          )
        })}
      </ol>
    </div>
  )
}

function GoalChanges({ summary }: { summary: StreakSummary }) {
  const { t } = useTranslation()
  if (!summary.goals.length) return null
  return (
    <details className="mt-3">
      <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold text-brand-dark">{t('streak.goalChanges', { count: summary.goals.length })}</summary>
      <ul className="flex flex-col gap-1 text-sm">
        {summary.goals.map((g) => (
          <li key={`${g.start_date}-${g.target}-${g.closed_on}`} className="flex justify-between gap-3 rounded-xl bg-card px-3 py-2">
            <span>{t('streak.perWeek', { count: g.target })}</span>
            <span className="text-muted">{g.closed_on ? t('streak.fromTo', { from: formatShortDate(g.start_date), to: formatShortDate(g.closed_on) }) : t('streak.since', { from: formatShortDate(g.start_date) })}</span>
          </li>
        ))}
      </ul>
    </details>
  )
}
