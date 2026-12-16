import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { Button, Card, PageHeader } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { formatDecimal, formatLongDate, toISODate } from '../../lib/format'
import { totals } from '../diary/model'
import { CoachPlanNotice } from '../diary/CoachPlanNotice'
import { useDiaryDay } from '../diary/store'
import { useMeasurements } from '../progress/api'
import { athleteToday, workoutDay } from '../progress/streakModel'
import { StreakLine } from '../progress/WeeklyGoal'
import { WeightSheet } from '../progress/WeightEntry'
import { useRoutines, type Routine } from '../training/api'
import { ActiveWorkoutBanner } from '../workout/ActiveWorkoutBanner'
import { useSessions } from '../workout/api'
import { usePendingSessions } from '../workout/outbox'
import { useStartWorkout } from '../workout/useStartWorkout'
import { nextRoutine, sessionsWithPending } from './next'
import { useMyPlan, type PlanRoutine } from '../coach/plansApi'
import { weekdayOf } from '../coach/plans'
import { assignedRoutine } from '../coach/assignedRoutine'
import { scheduledToday, useSchedule } from '../training/schedule'
import { programStatus, programToday, routineInWeek } from '../training/myProgram'
import { useMyProgram } from '../training/myProgramApi'
import { SpaceSwitch } from '../coach/SpaceSwitch'
import { CoachLine } from '../coach/Connected'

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
        {!profile?.is_coach && <CoachLine place="top" />}
        {profile?.tracks_training
          ? <WithTraining ownerId={me?.id} tracksNutrition={!!profile.tracks_nutrition} />
          : <DayList ownerId={me?.id} training={null} tracksNutrition={!!profile?.tracks_nutrition} />}
        {!profile?.is_coach && <CoachLine place="bottom" />}
      </div>
    </>
  )
}

function WithTraining({ ownerId, tracksNutrition }: { ownerId: string | undefined; tracksNutrition: boolean }) {
  const training = useTodayTraining()
  return (
    <>
      <TrainingCard training={training} />
      <DayList ownerId={ownerId} training={training} tracksNutrition={tracksNutrition} />
      <StreakLine ownerId={ownerId} />
    </>
  )
}

type Mark = 'done' | 'partly' | 'open'

interface DayRow { key: string; mark: Mark; title: string; detail: string; action?: ReactNode; onClick?: () => void }

/** Today's few things, each ticked once it is done: the workout, the meals, the weight. */
function DayList({ ownerId, training, tracksNutrition }: { ownerId: string | undefined; training: TodayTraining | null; tracksNutrition: boolean }) {
  const { t } = useTranslation()
  const today = toISODate(new Date())
  const { day } = useDiaryDay(tracksNutrition ? ownerId : undefined, today)
  const { data: weights } = useMeasurements('weight')
  const [weighing, setWeighing] = useState(false)
  const latest = weights?.[0]
  const kcal = day ? totals(day.entries).kcal : 0
  const target = day?.target ? Number(day.target.kcal) : null
  const rows: DayRow[] = []
  if (training) {
    const trained = training.doneToday.length > 0
    const rest = training.restDay && !training.planned
    rows.push({
      key: 'training',
      mark: trained || rest ? 'done' : 'open',
      title: t('today.training'),
      detail: trained ? training.doneToday.map((s) => s.name).join(', ') : rest ? t('today.restDay') : training.next?.name ?? t('today.emptyWorkout'),
    })
  }
  if (tracksNutrition && day) {
    rows.push({
      key: 'nutrition',
      mark: day.status === 'complete' || (target !== null && kcal >= target * 0.9) ? 'done' : day.entries.length ? 'partly' : 'open',
      title: t('today.nutritionShort'),
      detail: target ? `${kcal} / ${formatDecimal(target)} kcal` : `${kcal} kcal`,
      action: (
        <Link to={`/ishrana?datum=${today}`} aria-label={t('today.addMeal')}
          className="grid size-11 shrink-0 place-items-center rounded-full bg-brand-soft text-xl font-bold text-brand-dark active:bg-line">+</Link>
      ),
    })
  }
  const weighed = !!latest && latest.measured_on === today
  rows.push({
    key: 'weight',
    mark: weighed ? 'done' : 'open',
    title: t('progress.bodyWeight'),
    detail: weighed ? t('today.weighed', { value: formatDecimal(Number(latest.value)) }) : t('today.weighIn'),
    onClick: () => setWeighing(true),
  })
  const done = rows.filter((r) => r.mark === 'done').length

  return (
    <Card>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xs font-bold uppercase tracking-widest text-muted">{t('today.yourDay')}</h2>
        <span className="text-sm font-semibold tabular-nums text-muted">{done}/{rows.length}</span>
      </div>
      <ul className="mt-1 flex flex-col divide-y divide-line">
        {rows.map((row) => {
          const inner = (
            <>
              <MarkIcon mark={row.mark} />
              <span className="min-w-0 flex-1 text-left">
                <span className="block font-semibold">{row.title}</span>
                <span className="block truncate text-sm text-muted tabular-nums">{row.detail}</span>
              </span>
            </>
          )
          return (
            <li key={row.key} className="flex min-h-16 items-center gap-3 py-1">
              {row.onClick
                ? <button type="button" onClick={row.onClick} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 active:opacity-70">{inner}</button>
                : <span className="flex min-w-0 flex-1 items-center gap-3">{inner}</span>}
              {row.action}
            </li>
          )
        })}
      </ul>
      {done === rows.length && (
        <p className="mt-2 rounded-2xl bg-emerald-500/10 px-3 py-2 text-sm font-semibold text-emerald-700" aria-live="polite">✓ {t('today.dayDone')}</p>
      )}
      {weighing && <WeightSheet onClose={() => setWeighing(false)} />}
    </Card>
  )
}

function MarkIcon({ mark }: { mark: Mark }) {
  const { t } = useTranslation()
  return (
    <span role="img" aria-label={t(`today.mark_${mark}`)}
      className={`grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold ${
        mark === 'done' ? 'bg-emerald-500 text-white' : mark === 'partly' ? 'bg-accent/25 text-ink ring-2 ring-accent' : 'ring-2 ring-line'}`}>
      {mark === 'done' ? '✓' : ''}
    </span>
  )
}

/** What today asks for: the workout of the coach, the program or the schedule, or the next one; and what was done. */

/**
 * The client's copy of a coach's workout with the words the program gives this week (a tempo, a
 * deload), as they stand in what the coach prescribed for the day.
 */
function withPlanNotes(routine: Routine, day: PlanRoutine | null | undefined): Routine {
  if (!day) return routine
  const exercises = routine.exercises.map((item, i) => {
    const given = day.exercises[i]
    return given && given.exercise_id === item.exercise.id && given.notes && given.notes !== item.notes ? { ...item, notes: given.notes } : item
  })
  return { ...routine, exercises, ...(day.notes ? { notes: day.notes } : {}) }
}
function useTodayTraining() {
  const { data: routines, isLoading } = useRoutines(true)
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
  const plan = useMyPlan(!!me && !me.profile.is_coach, true)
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
  const currentVersion = plan.data?.versions.find((v) => v.state === 'current')
  const sequence = !!currentVersion?.sequential
  const sequenceComplete = !!currentVersion?.sequence_complete
  const slot = planToday?.assigned_slot
  // While the server has not acknowledged this exact completion, don't suggest it again.
  const sequencePending = sequence && !!slot && (pending ?? []).some((row) => !row.deleteRequested && !row.error &&
    row.payload.plan_snapshot?.assigned_slot?.version_id === slot.version_id && row.payload.plan_snapshot.assigned_slot.index === slot.index)
  const plannedId = coachPlan ? planToday?.routine?.id ?? null : ownToday ?? null
  const restDay = sequence ? false : coachPlan ? !!planToday && !planToday.routine : ownToday === null
  const plannedDone = !sequence && !!plannedId && doneToday.some((s) => s.routine_id === plannedId)
  const prescribed = routines?.find((r) => r.id === plannedId)
  // A coach's program over several weeks: the client's copy with what this week changes.
  const coachWeeks = plan.data?.versions.find((v) => v.state === 'current')?.program_weeks?.length ?? 1
  const byWeek = coachPlan && coachWeeks > 1
  const exact = sequence && planToday?.routine && slot ? assignedRoutine(prescribed, planToday.routine) : null
  const planned = sequence ? exact && slot && !sequencePending ? { ...exact, assigned_slot: slot } : null : plannedId && !plannedDone
    ? fromProgram?.routine
      ?? (planToday?.routine?.individual_edit ? assignedRoutine(prescribed, planToday.routine) : prescribed && byWeek ? withPlanNotes(routineInWeek(prescribed, [{ days: [], changes: (planToday?.changes ?? []).map((c) => ({ ...c, scope: 'once' })) }], 1), planToday?.routine)
        : prescribed && coachPlan ? withPlanNotes(prescribed, planToday?.routine) : prescribed)
      ?? null
    : null
  const planUnknown = !!me && !me.profile.is_coach && (!plan.isFetched || (plan.isError && plan.data === undefined))
  const next = planUnknown ? null : sequence ? planned : planned ?? (planToday?.routine?.individual_edit && !plannedDone ? null : routines ? nextRoutine(routines, recent) : null)
  const onStart = async (routine: Parameters<typeof start>[0]) => {
    setStarting(true)
    try {
      // What the coach (or the program's week) prescribes comes before last time's results.
      await start(routine, { planFirst: !!routine && routine === planned && (coachPlan || routine === fromProgram?.routine) })
    } finally {
      setStarting(false)
    }
  }
  return { routines, isLoading, doneToday, restDay, coachPlan, fromProgram, planned, planToday, byWeek, next, starting, onStart, sequence, sequenceComplete, sequencePending, planUnknown, planError: plan.isError, retryPlan: plan.refetch }
}

type TodayTraining = ReturnType<typeof useTodayTraining>

function TrainingCard({ training }: { training: TodayTraining }) {
  const { t } = useTranslation()
  const { routines, isLoading, doneToday, restDay, coachPlan, fromProgram, planned, planToday, byWeek, next, starting, onStart, sequence, sequenceComplete, sequencePending, planUnknown, planError, retryPlan } = training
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
          <p className="text-xs font-bold uppercase tracking-widest text-muted">{planned ? (sequence ? t('today.nextWorkout') + ` · ${t('myProgram.week', { week: planToday?.week })}` : fromProgram ? t('today.programWorkout', { week: fromProgram.week }) : t(coachPlan ? 'today.plannedWorkout' : 'today.scheduledWorkout') + (byWeek ? ` · ${t('myProgram.week', { week: planToday?.week })}` : '')) : t('today.nextWorkout')}</p>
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
      ) : planUnknown ? (
        <><p className="mt-2 text-sm text-muted">{t(planError ? 'errors.loadFailed' : 'common.loading')}</p>
          {planError && <Button variant="secondary" onClick={() => void retryPlan()}>{t('common.retry')}</Button>}</>
      ) : sequence ? (
        <><p className="mt-2 text-sm text-muted">{t(sequenceComplete ? 'today.assignedComplete' : sequencePending ? 'today.assignedSync' : 'trainingHub.assignedUnavailable')}</p>
          <Link to="/trening/od-trenera" className={linkClass}>{t('trainingHub.assignedProgram')}</Link></>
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
