import { Capacitor } from '@capacitor/core'
import { Haptics, ImpactStyle } from '@capacitor/haptics'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router-dom'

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

/** Home: this week's goal, the streak and one calm sentence. */
export function WeeklyGoalCard({ ownerId }: { ownerId: string | undefined }) {
  const { t } = useTranslation()
  const { data, isLoading, isError } = useWeeklyStreak(ownerId)
  useGoalReachedFeedback(ownerId, data)
  if (isLoading) return <div aria-busy="true" aria-label={t('common.loading')} className="h-36 animate-pulse rounded-3xl bg-card motion-reduce:animate-none" />
  if (isError || !data) return null
  return (
    <Card>
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold">{t('streak.title')}</h2>
        <Link to="/napredak#nedeljni-cilj" className="-my-2 flex min-h-11 items-center px-1 text-sm font-semibold text-brand-dark">{t('streak.details')} ›</Link>
      </div>
      {data.week.target !== null && <WeekProgress summary={data} />}
      {!data.goal && <SetGoal summary={data} />}
    </Card>
  )
}

function WeekProgress({ summary }: { summary: StreakSummary }) {
  const { t } = useTranslation()
  const { week, streak } = summary
  const target = week.target ?? 0
  const share = target ? Math.min(1, week.count / target) : 0
  const message = streakMessage(summary)
  return (
    <div className="mt-2 flex flex-col gap-3">
      <div className="flex items-end justify-between gap-3">
        <p className="text-sm">
          <span className="font-display text-3xl font-bold tabular-nums">{week.count}</span>
          <span className="text-lg font-semibold tabular-nums text-muted">/{target}</span>
          <span className="ml-1.5 text-muted">{t('streak.workoutsThisWeek', { count: target })}</span>
        </p>
        <StreakBadge weeks={streak.current} />
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuemin={0} aria-valuemax={target} aria-valuenow={Math.min(week.count, target)}
        aria-label={t('streak.progressAria', { count: week.count, target })}>
        <div className={`h-full rounded-full ${week.met ? 'bg-emerald-500' : 'bg-accent'} motion-safe:transition-[width] motion-safe:duration-700`} style={{ width: `${Math.round(share * 100)}%` }} />
      </div>
      <WeekDays summary={summary} />
      {message && <p className="text-sm" aria-live="polite">{week.met && <span aria-hidden className="mr-1">✓</span>}{t(message.key, message.values)}</p>}
    </div>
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
function WeekDays({ summary }: { summary: StreakSummary }) {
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
              day.count ? 'bg-accent text-black' : future ? 'border border-dashed border-line' : 'bg-line/70'} ${today ? 'ring-2 ring-ink ring-offset-2 ring-offset-card' : ''}`}>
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

/** Progress: the streak, this week, changing the goal and the weeks before. */
export function WeeklyStreakSection({ ownerId }: { ownerId: string | undefined }) {
  const { t } = useTranslation()
  const { data, isLoading, isError, error, refetch } = useWeeklyStreak(ownerId)
  useGoalReachedFeedback(ownerId, data)
  const { hash } = useLocation()
  const loaded = !!data
  useEffect(() => {
    // Opened from the home card ("Details"): bring the section into view once it is there.
    if (hash === '#nedeljni-cilj' && loaded) document.getElementById('nedeljni-cilj')?.scrollIntoView({ block: 'start' })
  }, [hash, loaded])
  return (
    <section id="nedeljni-cilj" className="flex scroll-mt-20 flex-col gap-2" aria-labelledby="weekly-goal-title">
      <h2 id="weekly-goal-title" className="font-semibold">{t('streak.title')}</h2>
      {isLoading ? <div aria-busy="true" aria-label={t('common.loading')} className="h-48 animate-pulse rounded-3xl bg-card motion-reduce:animate-none" />
        : isError || !data ? (
          <Card><FormError message={errorMessage(error)} />
            <Button variant="secondary" className="mt-2 w-full" onClick={() => void refetch()}>{t('common.retry')}</Button></Card>
        ) : (
          <>
            <Card>
              <div className="grid grid-cols-2 gap-3">
                <Stat label={t('streak.currentLabel')} value={t('streak.weeks', { count: data.streak.current })} />
                <Stat label={t('streak.longestLabel')} value={t('streak.weeks', { count: data.streak.longest })} />
              </div>
              <div className="mt-4">{data.week.target !== null && <WeekProgress summary={data} />}
      {!data.goal && <SetGoal summary={data} />}</div>
            </Card>
            {data.goal && <ChangeGoal key={data.goal.id + data.goal.target} summary={data} />}
            <History summary={data} />
            <p className="text-xs text-muted">{t('streak.rules')}</p>
          </>
        )}
    </section>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-surface p-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</p>
      <p className="mt-0.5 font-display text-xl font-bold tabular-nums">{value}</p>
    </div>
  )
}

function ChangeGoal({ summary }: { summary: StreakSummary }) {
  const { t } = useTranslation()
  const save = useSetWeeklyGoal()
  const stop = useStopWeeklyGoal()
  const current = summary.goal!.target
  const [value, setValue] = useState(current)
  const confirmStop = () => { if (window.confirm(t('streak.stopConfirm'))) stop.mutate() }
  return (
    <Card>
      <p className="text-sm font-semibold">{t('streak.change')}</p>
      <p className="mt-0.5 text-xs text-muted">{t('streak.changeHint')}</p>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <Stepper value={value} onChange={setValue} label={t('streak.target')} />
        {value !== current && <Button onClick={() => save.mutate(value)} disabled={save.isPending}>{save.isPending ? t('common.saving') : t('common.save')}</Button>}
      </div>
      <FormError message={save.error ? errorMessage(save.error) : stop.error ? errorMessage(stop.error) : null} />
      <Button variant="ghost" className="mt-2 w-full" onClick={confirmStop} disabled={stop.isPending}>{t('streak.stop')}</Button>
    </Card>
  )
}

function History({ summary }: { summary: StreakSummary }) {
  const { t } = useTranslation()
  const past = summary.history.filter((w) => !w.current)
  if (!past.length && !summary.goals.length) return null
  return (
    <Card title={t('streak.historyTitle')}>
      {past.length ? (
        <ul className="flex flex-col divide-y divide-line">
          {past.map((w) => (
            <li key={w.week_start} className="flex items-center gap-3 py-2.5 text-sm">
              <span className="w-20 shrink-0 text-muted">{formatShortDate(w.week_start)}</span>
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-line" aria-hidden>
                <span className={`block h-full rounded-full ${w.met ? 'bg-emerald-500' : 'bg-accent/70'}`}
                  style={{ width: `${w.target ? Math.min(100, Math.round((w.count / w.target) * 100)) : 0}%` }} />
              </span>
              <span className="w-24 shrink-0 text-right tabular-nums">
                {w.target === null ? t('streak.noGoalWeek', { count: w.count }) : `${w.count}/${w.target}${w.met ? ' ✓' : ''}`}
              </span>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-muted">{t('streak.noHistory')}</p>}
      {summary.goals.length > 0 && (
        <details className="mt-2">
          <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold text-brand-dark">{t('streak.goalChanges', { count: summary.goals.length })}</summary>
          <ul className="flex flex-col gap-1 text-sm">
            {summary.goals.map((g) => (
              <li key={`${g.start_date}-${g.target}-${g.closed_on}`} className="flex justify-between gap-3 rounded-xl bg-surface px-3 py-2">
                <span>{t('streak.perWeek', { count: g.target })}</span>
                <span className="text-muted">{g.closed_on ? t('streak.fromTo', { from: formatShortDate(g.start_date), to: formatShortDate(g.closed_on) }) : t('streak.since', { from: formatShortDate(g.start_date) })}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </Card>
  )
}
