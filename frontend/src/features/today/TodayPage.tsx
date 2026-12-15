import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { Button, Card, PageHeader } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { formatDecimal, formatLongDate, toISODate } from '../../lib/format'
import { totals } from '../diary/model'
import { CoachPlanNotice } from '../diary/CoachPlanNotice'
import { useDiaryDay } from '../diary/store'
import { useMeasurements } from '../progress/api'
import { athleteToday, withPending, workoutDay } from '../progress/streakModel'
import { useStreak } from '../progress/streakApi'
import { Ring } from '../progress/Ring'
import { WeekStrip } from '../progress/WeeklyGoal'
import { WeightSheet } from '../progress/WeightEntry'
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

const linkClass = 'flex min-h-11 items-center text-sm font-semibold text-brand-dark'

/** Home on one screen: today's workout first, then this week in three numbers and the days of the week. */
export function TodayPage() {
  const { me } = useAuth()
  const { t } = useTranslation()
  const profile = me?.profile
  const name = profile?.display_name

  return (
    <>
      <PageHeader
        compact
        title={name ? t('today.greeting', { name }) : t('today.title')}
        subtitle={formatLongDate(new Date())}
        action={
          <>
            <SpaceSwitch />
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
      <div className="today-main flex flex-col gap-3">
        <CoachPlanNotice />
        <ActiveWorkoutBanner />
        {profile?.tracks_training && <TrainingCard />}
        <TodayRings ownerId={me?.id} tracksTraining={!!profile?.tracks_training} tracksNutrition={!!profile?.tracks_nutrition} />
        {profile?.tracks_training && <WeekStrip ownerId={me?.id} />}
      </div>
    </>
  )
}

/** This week's workouts, today's calories and the body weight: each one tap away from where it is changed. */
function TodayRings({ ownerId, tracksTraining, tracksNutrition }: { ownerId: string | undefined; tracksTraining: boolean; tracksNutrition: boolean }) {
  const { t } = useTranslation()
  const streak = useStreak(tracksTraining && !!ownerId)
  // Workouts waiting to be sent (offline) count at once.
  const pending = usePendingSessions(tracksTraining ? ownerId : undefined)
  const week = streak.data ? withPending(streak.data, pending ?? []).week : undefined
  const { day } = useDiaryDay(tracksNutrition ? ownerId : undefined, toISODate(new Date()))
  const { data: weights } = useMeasurements('weight')
  const [weighing, setWeighing] = useState(false)
  const latest = weights?.[0]
  const kcal = day ? totals(day.entries).kcal : null
  const target = day?.target ? Number(day.target.kcal) : null
  const tile = 'flex min-h-32 flex-col items-center justify-center gap-1.5 rounded-3xl bg-card p-2 text-center ring-1 ring-line/60 active:bg-brand-soft'
  const label = 'text-xs font-semibold text-muted'

  return (
    <div className={`grid gap-2 ${tracksTraining && tracksNutrition ? 'grid-cols-3' : tracksTraining || tracksNutrition ? 'grid-cols-2' : 'grid-cols-1'}`}>
      {tracksTraining && (
        <Link to="/napredak" className={tile} aria-label={t('today.ringWorkoutsAria', { count: week?.count ?? 0, target: week?.target ?? 0 })}>
          <Ring share={week?.target ? week.count / week.target : null} done={week?.met}>
            <span className="font-display text-2xl font-bold tabular-nums">{week?.count ?? '–'}</span>
            {week?.target ? <span className="text-sm font-semibold text-muted">/{week.target}</span> : null}
          </Ring>
          <span className={label}>{t('today.statWorkoutsWeek')}</span>
        </Link>
      )}
      {tracksNutrition && (
        <Link to="/ishrana" className={tile} aria-label={t('today.ringKcalAria', { kcal: kcal ?? 0 })}>
          <Ring share={kcal !== null && target ? kcal / target : null}>
            <span className="block font-display text-xl font-bold tabular-nums">{kcal ?? '–'}</span>
            {target ? <span className="block text-[11px] font-semibold text-muted tabular-nums">/{formatDecimal(target)}</span> : null}
          </Ring>
          <span className={label}>{t('today.statKcal')}</span>
        </Link>
      )}
      <button type="button" className={tile} onClick={() => setWeighing(true)} aria-label={t('today.weightToday')}>
        <Ring share={null}>
          <span className="font-display text-2xl font-bold tabular-nums">{latest ? formatDecimal(Number(latest.value)) : '+'}</span>
          {latest && <span className="block text-xs font-semibold text-muted">kg</span>}
        </Ring>
        <span className={label}>{latest ? t('today.weightAdd') : t('today.weightFirst')}</span>
      </button>
      {weighing && <WeightSheet onClose={() => setWeighing(false)} />}
    </div>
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
    <Card>
      <h2 className="sr-only">{t('today.training')}</h2>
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
          <p className="text-xs font-bold uppercase tracking-widest text-muted">{planned ? (fromProgram ? t('today.programWorkout', { week: fromProgram.week }) : t(coachPlan ? 'today.plannedWorkout' : 'today.scheduledWorkout') + (byWeek ? ` · ${t('myProgram.week', { week: planToday?.week })}` : '')) : t('today.nextWorkout')}</p>
          <p className="mt-1 text-2xl font-bold tracking-tight">{next.name}</p>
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
