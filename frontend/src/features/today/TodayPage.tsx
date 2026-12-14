import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import todayPhoto from '../../assets/photos/today.webp'
import trainingPhoto from '../../assets/photos/card-training.webp'
import nutritionPhoto from '../../assets/photos/card-nutrition.webp'
import weightPhoto from '../../assets/photos/card-weight.webp'
import { Button, Card, PageHeader } from '../../components/ui'
import { photoStyle } from '../../lib/photoStyle'
import { useAuth } from '../../lib/auth'
import { errorMessage } from '../../lib/api'
import { formatDecimal, formatLongDate, formatShortDate, fromISODate, getFormatLocale, parseDecimal, toISODate } from '../../lib/format'
import { uuid } from '../../lib/uuid'
import { totals } from '../diary/model'
import { CoachPlanNotice } from '../diary/CoachPlanNotice'
import { useDiaryDay } from '../diary/store'
import { useAddMeasurement, useMeasurements } from '../progress/api'
import { mondayOf } from '../progress/week'
import { athleteToday, withPending, workoutDay } from '../progress/streakModel'
import { useStreak } from '../progress/streakApi'
import { addDays } from '../../lib/format'
import { WeeklyGoalCard } from '../progress/WeeklyGoal'
import { useRoutines } from '../training/api'
import { ActiveWorkoutBanner } from '../workout/ActiveWorkoutBanner'
import { useSessions } from '../workout/api'
import { usePendingSessions } from '../workout/outbox'
import { useStartWorkout } from '../workout/useStartWorkout'
import { nextRoutine, sessionsWithPending } from './next'
import { useMyPlan } from '../coach/plansApi'
import { weekdayOf } from '../coach/plans'
import { scheduledToday, useSchedule } from '../training/schedule'
import { programStatus, programToday, routineInWeek } from '../training/myProgram'
import { useMyProgram } from '../training/myProgramApi'
import { SpaceSwitch } from '../coach/SpaceSwitch'
import { LanguageMenu } from '../../components/LanguageMenu'

const linkClass = 'flex min-h-11 items-center text-sm font-semibold text-brand-dark'

/** Početni ekran: sledeći trening, ishrana danas, težina — sa brzim ulazima. */
export function TodayPage() {
  const { me } = useAuth()
  const { t } = useTranslation()
  const profile = me?.profile
  const name = profile?.display_name

  return (
    <>
      <PageHeader
        title={name ? t('today.greeting', { name }) : t('today.title')}
        subtitle={formatLongDate(new Date())}
        action={
          <>
            <SpaceSwitch />
            <LanguageMenu />
            <Link
              to="/profil"
              aria-label={t('today.profileAria')}
              className="flex size-11 shrink-0 items-center justify-center rounded-full bg-brand-soft font-bold text-brand-dark"
            >
              {(name || me?.email || '?').charAt(0).toUpperCase()}
            </Link>
          </>
        }
      />
      <div className="today-main">
        <CoachPlanNotice />
        <TodayHero ownerId={me?.id} tracksTraining={!!profile?.tracks_training} tracksNutrition={!!profile?.tracks_nutrition} />
        <div className="mt-4"><ActiveWorkoutBanner /></div>
        {profile?.tracks_training && <div className="mt-4"><WeeklyGoalCard ownerId={me?.id} /></div>}
        <div className="today-dashboard-grid">
          {profile?.tracks_training && <TrainingCard />}
          {profile?.tracks_nutrition && me && <NutritionCard ownerId={me.id} />}
          <WeightCard />
        </div>
      </div>
    </>
  )
}

/** Tamni panel sa stvarnim brojevima: treninzi ove nedelje, kalorije danas, poslednja težina. */
function TodayHero({ ownerId, tracksTraining, tracksNutrition }: { ownerId: string | undefined; tracksTraining: boolean; tracksNutrition: boolean }) {
  const { t } = useTranslation()
  const now = new Date()
  const workoutToday = athleteToday(now)
  const nutritionToday = toISODate(now)
  const monday = mondayOf(workoutToday)
  const streak = useStreak(tracksTraining && !!ownerId)
  // Treninzi koji čekaju slanje (bez interneta) se vide odmah.
  const pending = usePendingSessions(tracksTraining ? ownerId : undefined)
  const { data: weights } = useMeasurements('weight')
  const { day } = useDiaryDay(tracksNutrition ? ownerId : undefined, nutritionToday)

  const weekday = new Intl.DateTimeFormat(getFormatLocale(), { weekday: 'narrow' })
  const workouts = streak.data ? withPending(streak.data, pending ?? []).week : undefined
  const days = workouts?.days.map((d) => d.date) ?? Array.from({ length: 7 }, (_, i) => addDays(monday, i))
  const localDays = (pending ?? []).filter((row) => !row.deleteRequested && !row.error && row.payload.exercises.some((e) => e.sets.length)).map((row) => workoutDay(row.payload.started_at, row.payload.utc_offset_minutes)).filter((d) => days.includes(d))
  const trained = new Set(workouts ? workouts.days.filter((d) => d.count > 0).map((d) => d.date) : localDays)
  const latest = weights?.[0]

  return (
    <section className="today-hero" aria-label={t('today.thisWeek')}>
      <div className="hero-photo" style={photoStyle(todayPhoto)} aria-hidden />
      <div className="topo-layer" aria-hidden />
      <p className="today-hero-kicker">{t('today.thisWeek')}</p>
      <div className="today-stats">
        {tracksTraining && (
          <div className="today-stat">
            <span className="stat-value">
              {workouts?.count ?? (localDays.length || '–')}
              {workouts?.target ? <small>/{workouts.target}</small> : null}
            </span>
            <span className="stat-label">{t('today.statWorkouts')}</span>
          </div>
        )}
        {tracksNutrition && (
          <div className="today-stat">
            <span className="stat-value">
              {day ? totals(day.entries).kcal : '–'}
              {day?.target ? <small>/{formatDecimal(day.target.kcal)}</small> : null}
            </span>
            <span className="stat-label">{t('today.statKcal')}</span>
          </div>
        )}
        <div className="today-stat">
          <span className="stat-value">{latest ? formatDecimal(Number(latest.value)) : '–'}</span>
          <span className="stat-label">{t('today.statWeight')}</span>
        </div>
      </div>
      {tracksTraining && (
        <div className="today-week" aria-hidden>
          {days.map((d) => (
            <div key={d} className={`today-day ${trained.has(d) ? 'is-done' : ''} ${d === workoutToday ? 'is-today' : ''}`}>
              <span />
              {weekday.format(fromISODate(d))}
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function TrainingCard() {
  const { t } = useTranslation()
  const { data: routines, isLoading } = useRoutines()
  const { me } = useAuth()
  const { data: pages } = useSessions(me?.id)
  const sessions = pages?.pages.flat() ?? []
  const pending = usePendingSessions(me?.id)
  const recent = sessionsWithPending(sessions, pending ?? [])
  const today = athleteToday()
  const streak = useStreak(!!me?.id)
  const week = streak.data ? withPending(streak.data, pending ?? []).week : undefined
  const weekCount = week?.count ?? null
  const start = useStartWorkout()
  const [starting, setStarting] = useState(false)

  const doneToday = recent.filter((s) => workoutDay(s.started_at, s.utc_offset_minutes) === today)
  // A coach's plan decides today's workout; without one (or once trained today) the usual next routine.
  const plan = useMyPlan(!!me && !me.profile.is_coach)
  const planToday = plan.data?.today ?? null
  // Without a coach's plan, the athlete's own week (Training tab) says what today is.
  const coachPlan = !!plan.data?.current_version_id
  // Asked once the coach's plan is known (a coach has none: he is never a client).
  const ownPlan = !!me && (me.profile.is_coach || plan.isFetched) && !coachPlan
  // "Moj program" with this week's numbers; the older weekly schedule only until a program starts.
  const program = useMyProgram(ownPlan)
  const fromProgram = ownPlan ? programToday(program.data, routines, today) : undefined
  const own = useSchedule(ownPlan && program.isFetched && (!program.data || programStatus(program.data, today).state === 'upcoming'))
  const ownToday = !ownPlan ? undefined : program.data && programStatus(program.data, today).state !== 'upcoming'
    ? fromProgram && (fromProgram.routine?.id ?? null)
    : scheduledToday(own.data, weekdayOf(new Date()))
  const plannedId = coachPlan ? planToday?.routine?.id ?? null : ownToday ?? null
  const restDay = coachPlan ? !!planToday && !planToday.routine : ownToday === null
  const plannedDone = !!plannedId && doneToday.some((s) => s.routine_id === plannedId)
  const prescribed = routines?.find((r) => r.id === plannedId)
  // A coach's program over several weeks: the client's copy with what this week changes.
  const coachWeeks = plan.data?.versions.find((v) => v.state === 'current')?.program_weeks?.length ?? 1
  const byWeek = coachPlan && coachWeeks > 1
  const planned = plannedId && !plannedDone
    ? fromProgram?.routine
      ?? (prescribed && byWeek ? routineInWeek(prescribed, [{ days: [], changes: (planToday?.changes ?? []).map((c) => ({ ...c, scope: 'once' })) }], 1) : prescribed)
      ?? null
    : null
  const next = planned ?? (routines ? nextRoutine(routines, recent) : null)
  const onStart = async (routine: Parameters<typeof start>[0]) => {
    setStarting(true)
    try {
      // What the coach (or the program's week) prescribes comes before last time's results.
      await start(routine, { planFirst: !!routine && routine === planned && (coachPlan || routine === fromProgram?.routine) })
    } finally {
      setStarting(false)
    }
  }

  return (
    <Card className="dashboard-card dashboard-card--training">
      <div className="card-photo" style={photoStyle(trainingPhoto)} aria-hidden />
      <div className="flex items-start justify-between gap-3">
        <h2 className="font-semibold">{t('today.training')}</h2>
        {weekCount !== null && (
          <span className="text-sm text-muted tabular-nums">
            {week?.target
              ? t('today.weekCount', {
                  count: weekCount,
                  target: week.target,
                })
              : t('today.weekCountNoTarget', {
                  count: weekCount,
                })}
          </span>
        )}
      </div>
      {doneToday.length > 0 && (
        <p className="mt-1 text-sm text-brand-dark">
          ✓{' '}
          {t('today.doneToday', {
            name: doneToday.map((s) => s.name).join(', '),
          })}
        </p>
      )}
      {isLoading && <p className="py-2 text-muted">{t('common.loading')}</p>}
      {next ? (
        <>
          {restDay && doneToday.length === 0 && <p className="mt-4 text-sm text-muted">{t(coachPlan ? 'today.planRestDay' : fromProgram ? 'today.programRestDay' : 'today.scheduleRestDay')}</p>}
          <p className="mt-5 text-xs font-bold uppercase tracking-widest text-muted">{planned ? (fromProgram ? t('today.programWorkout', { week: fromProgram.week }) : t(coachPlan ? 'today.plannedWorkout' : 'today.scheduledWorkout') + (byWeek ? ` · ${t('myProgram.week', { week: planToday?.week })}` : '')) : t('today.nextWorkout')}</p>
          <p className="mt-1 text-xl font-bold tracking-tight">{next.name}</p>
          <p className="truncate text-sm text-muted">{next.exercises.map((e) => e.exercise.name).join(' · ')}</p>
          <Button className="mt-3 w-full" onClick={() => void onStart(next)} disabled={starting}>
            {t('today.start', { name: next.name })}
          </Button>
          <div className="mt-1 flex justify-between">
            <button type="button" className={linkClass} onClick={() => void onStart(null)} disabled={starting}>
              {t('today.emptyWorkout')}
            </button>
            <Link to="/trening" className={linkClass}>
              {t('today.allRoutines')}
            </Link>
          </div>
        </>
      ) : (
        routines && (
          <>
            <p className="mt-2 text-sm text-muted">{t('today.noRoutines')}</p>
            <div className="mt-3 flex flex-col gap-2">
              <Link
                to="/trening/rutine/nova"
                className="flex min-h-12 items-center justify-center rounded-xl bg-brand font-semibold text-white active:bg-brand-dark"
              >
                {t('training.newRoutine')}
              </Link>
              <Button variant="ghost" onClick={() => void onStart(null)} disabled={starting}>
                {t('today.emptyWorkout')}
              </Button>
            </div>
          </>
        )
      )}
    </Card>
  )
}

function NutritionCard({ ownerId }: { ownerId: string }) {
  const { t } = useTranslation()
  const today = toISODate(new Date())
  // Radi i bez interneta: dan je sačuvan na telefonu.
  const { day } = useDiaryDay(ownerId, today)
  if (!day) return null
  const tot = totals(day.entries)
  const target = day.target ?? null
  const share = target ? Math.min(1, tot.kcal / target.kcal) : 0
  const diff = target ? target.kcal - tot.kcal : 0

  return (
    <Card className="dashboard-card dashboard-card--nutrition">
      <div className="card-photo" style={photoStyle(nutritionPhoto)} aria-hidden />
      <div className="flex items-start justify-between gap-3">
        <h2 className="font-semibold">{t('today.nutrition')}</h2>
        <Link to="/ishrana" className={`-my-2 ${linkClass}`}>
          {t('today.openDiary')}
        </Link>
      </div>
      <p className="dashboard-metric mt-3 tabular-nums">
        {tot.kcal}
        {target && <span className="text-xl font-semibold text-muted"> / {formatDecimal(target.kcal)}</span>}{' '}
        <span className="text-base font-medium text-muted">{t('nutrition.kcal')}</span>
      </p>
      {target ? (
        <>
          <div className="dashboard-progress mt-4" aria-hidden>
            <div style={{ width: `${Math.round(share * 100)}%` }} />
          </div>
          <p className="mt-1 text-sm text-muted tabular-nums">
            {diff >= 0 ? t('diary.remaining', { kcal: formatDecimal(diff) }) : t('diary.overTarget', { kcal: formatDecimal(-diff) })}
          </p>
        </>
      ) : (
        <Link to="/ishrana/cilj" className={linkClass}>
          {t('today.setTarget')}
        </Link>
      )}
      {day.entries.length > 0 && (
        <p className="mt-1 text-sm text-muted tabular-nums">
          {t('nutrition.proteinShort')} {formatDecimal(tot.protein.value)} g · {t('nutrition.carbsShort')} {formatDecimal(tot.carbs.value)} g ·{' '}
          {t('nutrition.fatShort')} {formatDecimal(tot.fat.value)} g
        </p>
      )}
      {day.entries.length === 0 && <p className="mt-1 text-sm">{t('today.nothingYet')}</p>}
      <Link
        to={`/ishrana?datum=${today}`}
        className="mt-3 flex min-h-12 items-center justify-center rounded-xl bg-brand-soft font-semibold text-brand-dark active:bg-line"
      >
        {t('today.addMeal')}
      </Link>
    </Card>
  )
}

function WeightCard() {
  const { t } = useTranslation()
  const { data } = useMeasurements('weight')
  const add = useAddMeasurement()
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  // Isti ID pri ponovnom pokušaju: server neće upisati merenje dva puta.
  const id = useRef(uuid())
  const latest = data?.[0]
  const today = toISODate(new Date())

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    const n = parseDecimal(value)
    if (n === null) return setError(t('progress.invalidValue'))
    add.mutate(
      { id: id.current, kind: 'weight', value: String(n), measured_on: today },
      {
        onSuccess: () => {
          id.current = uuid()
          setValue('')
          setSaved(true)
        },
      },
    )
  }

  return (
    <Card className="dashboard-card dashboard-card--weight">
      <div className="card-photo card-photo--object" style={photoStyle(weightPhoto)} aria-hidden />
      <div className="flex items-start justify-between gap-3">
        <h2 className="font-semibold">{t('progress.bodyWeight')}</h2>
        <Link to="/napredak/merenja" className={`-my-2 ${linkClass}`}>
          {t('progress.allMeasurements')}
        </Link>
      </div>
      {latest && (
        <p className="text-sm text-muted tabular-nums">
          {t('today.lastWeight', {
            value: formatDecimal(Number(latest.value)),
            date: latest.measured_on === today ? t('diary.today').toLowerCase() : formatShortDate(latest.measured_on),
          })}
        </p>
      )}
      <form onSubmit={onSubmit} noValidate className="mt-2 flex gap-2">
        <input
          value={value}
          onChange={(e) => {
            setValue(e.target.value)
            setSaved(false)
          }}
          inputMode="decimal"
          placeholder={t('today.weightPlaceholder')}
          aria-label={t('today.weightToday')}
          className="min-h-12 min-w-0 flex-1 rounded-xl border border-line bg-surface px-4 text-base tabular-nums outline-none focus:border-brand focus:bg-card"
        />
        <Button type="submit" disabled={add.isPending} className="shrink-0">
          {t('today.saveWeight')}
        </Button>
      </form>
      {saved && <p className="mt-1 text-sm text-brand-dark">✓ {t('today.weightSaved')}</p>}
      {(error || add.isError) && <p className="mt-1 text-sm text-danger">{error ?? errorMessage(add.error)}</p>}
    </Card>
  )
}
