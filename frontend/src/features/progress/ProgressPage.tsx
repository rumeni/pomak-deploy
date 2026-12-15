import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useBackTo } from '../../lib/backNavigation'
import { Link, useLocation, useNavigate } from 'react-router-dom'

import { Button, Card, EmptyState, PageHeader, ScreenHeader } from '../../components/ui'
import { LineChart } from '../../components/LineChart'
import { addDays, formatDecimal, formatShortDate, toISODate } from '../../lib/format'
import { useAuth } from '../../lib/auth'
import { getCurrentUserId } from '../../lib/currentUser'
import { usePendingSessions } from '../workout/outbox'
import { MEASUREMENT_KINDS, useGoals, usePerformedExercises, useMeasurements, useStats, useWeek, type MeasurementKind } from './api'
import { changeSince, measurementPoints } from './format'
import { adultBmi } from './bmi'
import { BmiPanel } from './BmiPanel'
import { GoalsSection } from './GoalsSection'
import { useStreak } from './streakApi'
import { withPending } from './streakModel'
import { WeekDays, WeeklyStreakSection } from './WeeklyGoal'
import { WeightSheet } from './WeightEntry'
import { mondayOf } from './week'
import { ExerciseThumb } from '../training/ExerciseImage'
import { Silhouette } from './Silhouette'
import { useSilhouetteOn } from './silhouettePrefs'

/** Napredak at a glance: this week, the streak, the body weight and new records; everything else one tap away. */
export function ProgressPage() {
  const { t } = useTranslation()
  const location = useLocation()
  const navigate = useNavigate()
  const { me } = useAuth()
  const pendingNotice = (location.state as { goalConflictNotice?: boolean } | null)?.goalConflictNotice === true
  // Preserve the notice on screen while consuming it from browser history.
  // A refresh or back/forward visit must not replay a stale conflict warning.
  const [goalConflictNotice] = useState(() => pendingNotice)

  useEffect(() => {
    if (pendingNotice) navigate('.', { replace: true, state: null })
  }, [pendingNotice, navigate])

  return (
    <>
      <PageHeader compact title={t('progress.title')} />
      <div className="flex flex-col gap-3 px-4 pb-8">
        {goalConflictNotice && (
          <p role="alert" className="rounded-2xl bg-card p-3 text-sm text-ink ring-1 ring-line">
            {t('progress.goalConflictNotice')}
          </p>
        )}
        <ThisWeek />
        <WeeklyStreakSection ownerId={me?.id} />
        <WeightCard />
        <RecordsCard />
        <ActiveGoals shown={goalConflictNotice} />
        <MoreLinks />
      </div>
    </>
  )
}

/** This week in three numbers; the whole week (and the ones before) is in the weekly review. */
function ThisWeek() {
  const { t } = useTranslation()
  const monday = mondayOf(toISODate(new Date()))
  const { data } = useWeek(monday)
  const ownerId = getCurrentUserId() ?? undefined
  const streak = useStreak(!!ownerId)
  const pending = usePendingSessions(ownerId)
  const summary = streak.data?.week.week_start === monday ? withPending(streak.data, pending ?? []) : undefined
  const workouts = summary?.week
  const count = workouts?.count ?? data?.workouts.count
  const target = workouts?.target ?? data?.workouts.target
  const change = data?.weight?.change != null ? Number(data.weight.change) : null
  const tile = 'flex min-w-0 flex-col gap-0.5 rounded-2xl bg-surface px-3 py-2.5'
  return (
    <Link to="/napredak/nedelja" className="block rounded-3xl bg-card p-4 ring-1 ring-line/60 active:bg-brand-soft" aria-label={t('week.open')}>
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-bold uppercase tracking-widest text-muted">{t('progress.thisWeek')}</h2>
        <span aria-hidden className="text-lg text-accent">›</span>
      </div>
      {summary && <div className="mt-3"><WeekDays summary={summary} /></div>}
      <div className="mt-3 grid grid-cols-3 gap-2">
        <div className={tile}>
          <span className="font-display text-2xl font-bold tabular-nums">{count ?? '–'}{target ? <span className="text-base text-muted">/{target}</span> : null}</span>
          <span className="text-xs text-muted">{t('progress.tileWorkouts')}</span>
        </div>
        <div className={tile}>
          <span className="font-display text-2xl font-bold tabular-nums">{data ? data.nutrition.complete_days : '–'}<span className="text-base text-muted">/7</span></span>
          <span className="text-xs text-muted">{t('progress.tileNutritionDays')}</span>
        </div>
        <div className={tile}>
          <span className="font-display text-2xl font-bold tabular-nums">{change === null ? '–' : `${change > 0 ? '+' : change < 0 ? '−' : '±'}${formatDecimal(Math.abs(change))}`}</span>
          <span className="text-xs text-muted">{t('progress.tileWeightChange')}</span>
        </div>
      </div>
    </Link>
  )
}

const PERIODS = [{ key: '30', days: 30 }, { key: '90', days: 90 }, { key: 'all', days: null }] as const
type Period = (typeof PERIODS)[number]['key']

/** Body weight or one measurement over a chosen time: the latest value, how much it changed and the curve. */
/** The way to "Kako izgledaš": a small outline once the person turned it on, else just the link. */
function BodyLink({ ownerId }: { ownerId: string }) {
  const { t } = useTranslation()
  const { me } = useAuth()
  const on = useSilhouetteOn(ownerId)
  const { data } = useMeasurements('weight')
  const weight = data?.length ? Number(data[0].value) : null
  const height = me?.profile.height_cm ? Number(me.profile.height_cm) : null
  const sex = me?.profile.sex
  const preview = on && weight && height && sex ? { sex, heightCm: height, weightKg: weight } : null
  return (
    <Link to="/napredak/telo" className="mt-3 flex min-h-12 items-center gap-3 rounded-2xl bg-surface px-3 py-2 active:bg-brand-soft">
      {preview && <Silhouette body={preview} className="h-12 w-auto shrink-0" />}
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{t('body.title')}</span>
        <span className="block text-xs text-muted">{on ? t('body.linkOn') : t('body.linkOff')}</span>
      </span>
      <span aria-hidden className="text-muted">›</span>
    </Link>
  )
}

function WeightCard() {
  const { t } = useTranslation()
  const { me } = useAuth()
  const [kind, setKind] = useState<MeasurementKind>('weight')
  const [period, setPeriod] = useState<Period>('90')
  const { data, isLoading, isError } = useMeasurements(kind)
  const [adding, setAdding] = useState(false)
  const unit = kind === 'weight' ? 'kg' : 'cm'
  const days = PERIODS.find((p) => p.key === period)!.days
  const from = days === null ? null : addDays(toISODate(new Date()), -days)
  const latest = data?.[0]
  const since = data ? changeSince(data, from) : null
  const points = data ? measurementPoints(data).filter((p) => from === null || p.date >= from) : []
  const bmi = kind === 'weight' && latest && me
    ? adultBmi(Number(latest.value), me.profile.height_cm ? Number(me.profile.height_cm) : NaN,
      me.profile.birth_date, latest.measured_on)
    : null
  const chip = (active: boolean) => `min-h-10 shrink-0 rounded-full px-3.5 text-sm font-semibold ring-1 ${active ? 'bg-ink text-white ring-ink' : 'bg-surface ring-line active:bg-brand-soft'}`
  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <h2 className="font-semibold">{t('progress.body')}</h2>
        <Button className="-my-1 shrink-0" onClick={() => setAdding(true)}>{t('today.saveWeight')}</Button>
      </div>
      <div className="-mx-4 mt-2 flex gap-2 overflow-x-auto px-4 pb-1" role="tablist" aria-label={t('progress.measurements')}>
        {MEASUREMENT_KINDS.map((k) => (
          <button key={k} type="button" role="tab" aria-selected={k === kind} className={chip(k === kind)} onClick={() => setKind(k)}>
            {t(`progress.kind_${k}`)}
          </button>
        ))}
      </div>
      {isLoading && <p className="py-2 text-muted">{t('common.loading')}</p>}
      {isError && <p className="py-2 text-danger">{t('progress.loadFailed')}</p>}
      {data && !latest && <p className="py-3 text-sm text-muted">{kind === 'weight' ? t('progress.noWeight') : t('progress.noMeasurements')}</p>}
      {latest && (
        <>
          <p className="mt-2 flex flex-wrap items-baseline gap-x-3 tabular-nums">
            <span className="dashboard-metric">{formatDecimal(Number(latest.value))} <span className="text-base font-medium text-muted">{unit}</span></span>
            {since && (
              <span className={`text-sm font-semibold ${since.change < 0 ? 'text-emerald-600' : 'text-muted'}`}>
                {t('progress.changeSince', { change: `${since.change > 0 ? '+' : since.change < 0 ? '−' : '±'}${formatDecimal(Math.abs(since.change))} ${unit}`, date: formatShortDate(since.from) })}
              </span>
            )}
          </p>
          <div className="mt-3 grid grid-cols-3 rounded-full bg-surface p-1 ring-1 ring-line" role="group" aria-label={t('progress.period')}>
            {PERIODS.map((p) => (
              <button key={p.key} type="button" aria-pressed={p.key === period} onClick={() => setPeriod(p.key)}
                className={`min-h-9 rounded-full text-sm font-semibold ${p.key === period ? 'bg-card shadow-sm ring-1 ring-line' : 'text-muted'}`}>
                {t(`progress.period_${p.key}`)}
              </button>
            ))}
          </div>
          {points.length > 1 ? (
            <div className="mt-2">
              <LineChart compact points={points} format={(v) => `${formatDecimal(Math.round(v * 10) / 10)} ${unit}`} label={t(`progress.kind_${kind}`)} />
            </div>
          ) : (
            <p className="mt-2 text-sm text-muted">{t('progress.fewInPeriod')}</p>
          )}
          {bmi && me && (
            <details className="mt-2">
              <summary className="flex min-h-11 cursor-pointer items-center text-sm text-muted tabular-nums">
                {t('progress.bmiLabel')}: {formatDecimal(bmi.value)}
                {me.profile.show_bmi_category === true && <> · {t(`progress.bmiCategory_${bmi.category}`)}</>}
              </summary>
              <BmiPanel bmi={bmi} ownerId={me.id} showCategory={me.profile.show_bmi_category === true} />
            </details>
          )}
        </>
      )}
      {me && <BodyLink ownerId={me.id} />}
      {adding && <WeightSheet kind={kind} onClose={() => setAdding(false)} />}
    </Card>
  )
}

/** Best lifts of the last 90 days that are also the best ever. */
function RecordsCard() {
  const { t } = useTranslation()
  const { data } = useStats('90')
  const records = data?.top_lifts.filter((lift) => lift.personal_best).slice(0, 3) ?? []
  if (!records.length) return null
  return (
    <Card>
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold"><span aria-hidden className="mr-1.5">🏆</span>{t('progress.records')}</h2>
        <Link to="/napredak/statistika" className="-my-2 flex min-h-11 items-center px-1 text-sm font-semibold text-brand-dark">{t('progress.allStats')} ›</Link>
      </div>
      <ul className="mt-1 flex flex-col divide-y divide-line">
        {records.map((lift) => (
          <li key={lift.exercise_id}>
            <Link to={`/napredak/vezba/${lift.exercise_id}`} className="flex min-h-12 items-center justify-between gap-3 py-2 active:bg-brand-soft">
              <span className="min-w-0 truncate font-medium">{lift.exercise}</span>
              <span className="shrink-0 text-right tabular-nums">
                <span className="font-semibold">{formatDecimal(Number(lift.weight_kg))} kg{lift.per_side ? ` ${t('stats.perSide')}` : ''} × {lift.reps}</span>
                <span className="block text-xs text-muted">{formatShortDate(lift.date)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  )
}

/** Goals on the page while one is running, or when a change of one was just refused; otherwise they are a link below. */
function ActiveGoals({ shown }: { shown: boolean }) {
  const { data } = useGoals()
  const running = data?.some((g) => g.kind !== 'workouts_per_week' && g.status === 'active')
  return running || shown ? <GoalsSection /> : null
}

function MoreLinks() {
  const { t } = useTranslation()
  const { data: exercises } = usePerformedExercises()
  const { data: goals } = useGoals()
  const running = goals?.some((g) => g.kind !== 'workouts_per_week' && g.status === 'active')
  const links = [
    { to: '/napredak/nedelja', title: t('week.open'), hint: t('progress.linkWeekHint') },
    { to: '/napredak/statistika', title: t('stats.open'), hint: t('progress.linkStatsHint') },
    { to: '/napredak/vezbe', title: exercises?.length ? t('progress.exercisesCount', { count: exercises.length }) : t('progress.exercises'), hint: t('progress.linkExercisesHint') },
    ...(running ? [] : [{ to: '/napredak/ciljevi', title: t('progress.goals'), hint: t('progress.linkGoalsHint') }]),
    { to: '/napredak/merenja', title: t('progress.allMeasurements'), hint: t('progress.linkMeasurementsHint') },
  ]
  return (
    <ul className="flex flex-col overflow-hidden rounded-3xl bg-card ring-1 ring-line/60">
      {links.map((link) => (
        <li key={link.to} className="border-b border-line last:border-0">
          <Link to={link.to} className="flex min-h-14 items-center gap-3 px-4 py-2 active:bg-brand-soft">
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{link.title}</span>
              <span className="block truncate text-sm text-muted">{link.hint}</span>
            </span>
            <span aria-hidden className="text-xl text-accent">›</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}

/** Every exercise the person has done, newest first. */
export function ExercisesPage() {
  const { t } = useTranslation()
  const back = useBackTo('/napredak')
  const { data, isLoading, isError } = usePerformedExercises()
  const today = toISODate(new Date())
  return (
    <>
      <ScreenHeader title={t('progress.exercises')} onBack={back} />
      <div className="flex flex-col gap-2 px-4 pb-8 pt-2">
        {isLoading && <p className="py-2 text-center text-muted">{t('common.loading')}</p>}
        {isError && <p className="py-2 text-center text-danger">{t('progress.loadFailed')}</p>}
        {data && !data.length && <EmptyState title={t('progress.noExercisesTitle')} text={t('progress.noExercisesText')} />}
        {!!data?.length && (
          <ul className="flex flex-col overflow-hidden rounded-3xl bg-card shadow-sm ring-1 ring-line/60">
            {data.map(({ exercise, last_performed, sessions }) => {
              const last = toISODate(new Date(last_performed))
              return (
                <li key={exercise.id} className="border-b border-line last:border-0">
                  <Link to={`/napredak/vezba/${exercise.id}`} className="flex min-h-16 items-center justify-between gap-3 px-4 py-2 active:bg-brand-soft">
                    <ExerciseThumb exercise={exercise} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{exercise.name}</span>
                      <span className="block text-sm text-muted">
                        {t('progress.sessionsCount', { count: sessions })} · {last === today ? t('diary.today') : formatShortDate(last)}
                      </span>
                    </span>
                    <span aria-hidden className="text-muted">›</span>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </>
  )
}

/** Goals for body weight and measurements, the running ones and the ones before. */
export function GoalsPage() {
  const { t } = useTranslation()
  const back = useBackTo('/napredak')
  return (
    <>
      <ScreenHeader title={t('progress.goals')} onBack={back} />
      <div className="px-4 pb-8 pt-2"><GoalsSection /></div>
    </>
  )
}
