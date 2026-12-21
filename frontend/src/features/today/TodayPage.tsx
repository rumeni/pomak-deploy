import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'

import { BottomSheet } from '../../components/BottomSheet'
import { Button, PageHeader } from '../../components/ui'
import { Arc, MacroBar, Sparkline } from '../../components/Viz'
import { MACRO_COLORS } from '../../components/macroColors'
import { useAuth } from '../../lib/auth'
import { formatDecimal, formatLongDate, formatShortDate, toISODate } from '../../lib/format'
import { totals } from '../diary/model'
import { CoachPlanNotice } from '../diary/CoachPlanNotice'
import { useDiaryDay } from '../diary/store'
import { mealForTime, mealLabel, mealSettings, visibleMeals } from '../diary/meals'
import { usePlannedMeals } from '../diary/plannedMeals'
import type { DiaryEntry, MealKey } from '../diary/types'
import { useMeasurements } from '../progress/api'
import { athleteToday, workoutDay } from '../progress/streakModel'
import { WeekTile } from '../progress/WeeklyGoal'
import { ExerciseThumb } from '../training/ExerciseImage'
import { WeightSheet } from '../progress/WeightEntry'
import { useRoutines, type Routine } from '../training/api'
import { ActiveWorkoutBanner } from '../workout/ActiveWorkoutBanner'
import { useSessions } from '../workout/api'
import { usePendingSessions } from '../workout/outbox'
import { useStartWorkout } from '../workout/useStartWorkout'
import { setProgress } from '../workout/model'
import { useActiveWorkoutRow } from '../workout/store'
import { nextRoutine, sessionsWithPending, topMuscles } from './next'
import { useMyPlan, type PlanRoutine } from '../coach/plansApi'
import { planDate, weekdayOf } from '../coach/plans'
import { assignedRoutine } from '../coach/assignedRoutine'
import { scheduledToday, useSchedule } from '../training/schedule'
import { programToday, routineInWeek } from '../training/myProgram'
import { useMyProgram } from '../training/myProgramApi'
import { SpaceSwitch } from '../coach/SpaceSwitch'
import { CoachLine } from '../coach/Connected'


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
        action={<SpaceSwitch />}
      />
      <div className="today-main flex flex-col gap-3">
        <CoachPlanNotice />
        {!profile?.tracks_training && <ActiveWorkoutBanner />}
        {!profile?.is_coach && <CoachLine place="top" />}
        {profile?.tracks_training
          ? <WithTraining ownerId={me?.id} tracksNutrition={!!profile.tracks_nutrition} />
          : <DayBoard ownerId={me?.id} training={null} tracksNutrition={!!profile?.tracks_nutrition} />}
        {!profile?.is_coach && <CoachLine place="bottom" />}
      </div>
    </>
  )
}

function WithTraining({ ownerId, tracksNutrition }: { ownerId: string | undefined; tracksNutrition: boolean }) {
  const training = useTodayTraining()
  return <DayBoard ownerId={ownerId} training={training} tracksNutrition={tracksNutrition} hero={<TrainingCard training={training} />} />
}

type Mark = 'done' | 'partly' | 'open'

interface DayRow { key: string; mark: Mark; title: string; detail: string }

/**
 * Today at a glance. Phone: one column. Desktop: the workout and the day's progress on the left,
 * nutrition, weight and the week on the right.
 */
function DayBoard({ ownerId, training, tracksNutrition, hero }: { ownerId: string | undefined; training: TodayTraining | null; tracksNutrition: boolean; hero?: ReactNode }) {
  const { t } = useTranslation()
  const today = toISODate(new Date())
  const { day } = useDiaryDay(tracksNutrition ? ownerId : undefined, today)
  const { data: weights } = useMeasurements('weight')
  const [weighing, setWeighing] = useState(false)
  const [choosingMeal, setChoosingMeal] = useState(false)
  const latest = weights?.[0]
  const sums = day ? totals(day.entries) : null
  const kcal = sums ? sums.kcal : 0
  const target = day?.target ? Number(day.target.kcal) : null
  const rows: DayRow[] = []
  if (training) {
    const trained = training.doneToday.length > 0
    const rest = training.restDay && !training.planned
    rows.push({
      key: 'training',
      mark: trained || rest ? 'done' : 'open',
      title: t('today.training'),
      detail: trained ? namesOnce(training.doneToday.map((s) => s.name)) : rest ? t('today.restDay') : training.next?.name ?? t('today.emptyWorkout'),
    })
  }
  if (tracksNutrition && day) {
    rows.push({
      key: 'nutrition',
      mark: day.status === 'complete' || (target !== null && kcal >= target * 0.9) ? 'done' : day.entries.length ? 'partly' : 'open',
      title: t('today.nutritionShort'),
      detail: target ? `${kcal} / ${formatDecimal(target)} kcal` : `${kcal} kcal`,
    })
  }
  const weighed = !!latest && latest.measured_on === today
  rows.push({
    key: 'weight',
    mark: weighed ? 'done' : 'open',
    title: t('today.weightTitle'),
    detail: weighed ? t('today.weighed', { value: formatDecimal(Number(latest.value)) }) : t('today.weighIn'),
  })
  const done = rows.filter((r) => r.mark === 'done').length
  const goal = (g: string | number | null | undefined) => (g === null || g === undefined ? null : Number(g))

  return (
    <div className="today-grid">
      <div className="flex min-w-0 flex-col gap-3">
        {hero}
        <section className="app-card !p-4" aria-labelledby="today-day-title">
          <div className="flex items-center justify-between gap-3">
            <h2 id="today-day-title" className="text-base font-semibold tracking-tight">{t('today.yourDay')}</h2>
            <span className="text-sm font-semibold tabular-nums text-muted">{done}/{rows.length}</span>
          </div>
          <ul className="mt-3 grid gap-2" style={{ gridTemplateColumns: `repeat(${rows.length}, minmax(0, 1fr))` }}>
            {rows.map((row) => (
              <li key={row.key} className="min-w-0" aria-label={`${row.title}: ${t(`today.mark_${row.mark}`)}. ${row.detail}`}>
                <span aria-hidden className={`block h-1.5 rounded-full ${row.mark === 'done' ? 'bg-accent' : row.mark === 'partly' ? 'bg-accent/45' : 'bg-brand-soft'}`} />
                <span aria-hidden className="mt-2 flex items-center gap-1 text-sm font-semibold">
                  {row.mark === 'done' && <svg viewBox="0 0 24 24" className="size-3.5 shrink-0 text-brand-dark" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5 9-10" /></svg>}
                  <span className="truncate">{row.title}</span>
                </span>
                <span aria-hidden className="block truncate text-xs text-muted tabular-nums">{row.detail}</span>
              </li>
            ))}
          </ul>
          {done === rows.length && (
            <p className="mt-3 rounded-2xl bg-accent/12 px-3 py-2 text-sm font-semibold text-brand-dark" aria-live="polite">✓ {t('today.dayDone')}</p>
          )}
        </section>
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        {tracksNutrition && day && sums && (
          <section className="app-card !p-4" aria-labelledby="today-nutrition-title">
            <div className="flex items-center gap-3 min-[360px]:gap-4">
              <Arc value={kcal} max={target ?? 0} size={112} stroke={10} label={target ? `${kcal} / ${formatDecimal(target)} kcal` : `${kcal} kcal`}>
                <span className="font-display text-2xl leading-none tabular-nums">{kcal}</span>
                <span className="mt-1 text-[11px] leading-tight text-muted">{target ? t('today.ofTarget', { target: formatDecimal(target) }) : 'kcal'}</span>
              </Arc>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
                  <h2 id="today-nutrition-title" className="flex items-center gap-1.5 font-semibold">
                    <svg aria-hidden viewBox="0 0 24 24" className="size-4 text-brand-dark" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M7 3v8M4 3v5a3 3 0 0 0 6 0V3M7 11v10M17 21V3c-2.5 1-4 4-4 8h4" /></svg>
                    {t('today.nutritionShort')}
                  </h2>
                  <button type="button" onClick={() => setChoosingMeal(true)} aria-label={t('today.addMeal')}
                    className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full bg-brand-soft px-3 text-sm font-semibold text-brand-dark active:bg-line">
                    <span aria-hidden className="text-base leading-none">+</span>{t('today.addMealShort')}
                  </button>
                </div>
                <div className="mt-2.5 flex flex-col gap-2">
                  <MacroBar row label={t('nutrition.protein')} value={sums.protein.value} target={goal(day.target?.protein_g)} color={MACRO_COLORS.protein} incomplete={sums.protein.unknown ? t('diary.unknownMacro', { count: sums.protein.unknown }) : null} />
                  <MacroBar row label={t('nutrition.carbs')} value={sums.carbs.value} target={goal(day.target?.carbs_g)} color={MACRO_COLORS.carbs} incomplete={sums.carbs.unknown ? t('diary.unknownMacro', { count: sums.carbs.unknown }) : null} />
                  <MacroBar row label={t('nutrition.fat')} value={sums.fat.value} target={goal(day.target?.fat_g)} color={MACRO_COLORS.fat} incomplete={sums.fat.unknown ? t('diary.unknownMacro', { count: sums.fat.unknown }) : null} />
                </div>
              </div>
            </div>
            {/* Onboarding asked for the body data a target needs, but the target itself (goal,
                activity, health questions) is set on its own page: point there until it exists. */}
            {!target && (
              <Link to="/ishrana/cilj" className="mt-3 flex min-h-11 items-center justify-between gap-3 rounded-2xl bg-brand-soft px-3.5 py-2 text-sm active:bg-line">
                <span className="min-w-0"><span className="block font-semibold text-brand-dark">{t('diary.setTarget')}</span>
                  <span className="block text-muted">{t('today.setTargetHint')}</span></span>
                <span aria-hidden className="shrink-0 text-lg font-semibold text-brand-dark">›</span>
              </Link>
            )}
          </section>
        )}
        {/* Side by side from 360 px; on the narrowest phones each tile gets the full width. */}
        <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2">
          <div className={`app-card flex min-w-0 flex-col !p-4 ${training ? '' : 'min-[360px]:col-span-2'}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-sm font-medium text-muted">{t('today.weightTitle')}</span>
              <button type="button" onClick={() => setWeighing(true)} className="min-h-9 shrink-0 rounded-full bg-accent px-3.5 text-sm font-semibold text-white active:scale-95">
                {t('today.saveWeight')}
              </button>
            </div>
            {latest && (
              <p className="mt-2 flex items-baseline gap-1">
                <span className="font-display text-4xl leading-none tabular-nums">{formatDecimal(Number(latest.value))}</span>
                <span className="text-sm text-muted">kg</span>
              </p>
            )}
            <p className="mt-1 text-xs text-muted">
              {weighed ? t('today.weighedToday') : t('today.weighIn')}
              {latest && !weighed ? <span className="block">{t('today.lastWeighed', { date: formatShortDate(latest.measured_on) })}</span> : null}
            </p>
            {weights && weights.length > 2 && (
              <Sparkline className="mt-auto pt-3" values={weights.slice(0, 14).map((w) => Number(w.value)).reverse()} width={140} height={44} />
            )}
          </div>
          {training && <WeekTile ownerId={ownerId} />}
        </div>
      </div>
      {weighing && <WeightSheet onClose={() => setWeighing(false)} />}
      {choosingMeal && <MealChooser date={today} entries={day?.entries ?? []} onClose={() => setChoosingMeal(false)} />}
    </div>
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
  const fromProgram = ownPlan ? programToday(program.data, routines) : undefined
  const own = useSchedule(ownPlan && program.isFetched && !program.data)
  const ownToday = !ownPlan ? undefined : program.data
    ? fromProgram && (fromProgram.routine?.id ?? null)
    : scheduledToday(own.data, weekdayOf(new Date()))
  const currentVersion = plan.data?.versions.find((v) => v.state === 'current')
  // A program the coach has already assigned from a later day: the client should know it is coming.
  const upcoming = plan.data?.versions.find((v) => v.state === 'upcoming') ?? null
  const sequence = !!currentVersion?.sequential
  const sequenceComplete = !!currentVersion?.sequence_complete
  const slot = planToday?.assigned_slot
  // While the server has not acknowledged this exact completion, don't suggest it again.
  const sequencePending = sequence && !!slot && (pending ?? []).some((row) => !row.deleteRequested && !row.error &&
    row.payload.plan_snapshot?.assigned_slot?.version_id === slot.version_id && row.payload.plan_snapshot.assigned_slot.index === slot.index)
  const personalSlot = fromProgram?.routine?.personal_slot
  const personalSequence = !!program.data?.next_slot && ownPlan
  const personalPending = !!personalSlot && (pending ?? []).some((row) => !row.deleteRequested && !row.error &&
    row.payload.routine_id === fromProgram?.routine?.id &&
    (!row.payload.plan_snapshot?.personal_slot || Object.keys(personalSlot).every((key) =>
      personalSlot[key as keyof typeof personalSlot] === row.payload.plan_snapshot?.personal_slot?.[key as keyof typeof personalSlot])))
  const plannedId = coachPlan ? planToday?.routine?.id ?? null : ownToday ?? null
  const restDay = sequence || personalSequence ? false : coachPlan ? !!planToday && !planToday.routine : ownToday === null
  const plannedDone = !sequence && !personalSequence && !!plannedId && doneToday.some((s) => s.routine_id === plannedId)
  const prescribed = routines?.find((r) => r.id === plannedId)
  // A coach's program over several weeks: the client's copy with what this week changes.
  const coachWeeks = plan.data?.versions.find((v) => v.state === 'current')?.program_weeks?.length ?? 1
  const byWeek = coachPlan && coachWeeks > 1
  const exact = sequence && planToday?.routine && slot ? assignedRoutine(prescribed, planToday.routine) : null
  const planned = personalSequence ? personalPending ? null : fromProgram?.routine ?? null : sequence ? exact && slot && !sequencePending ? { ...exact, assigned_slot: slot } : null : plannedId && !plannedDone
    ? fromProgram?.routine
      ?? (planToday?.routine?.individual_edit ? assignedRoutine(prescribed, planToday.routine) : prescribed && byWeek ? withPlanNotes(routineInWeek(prescribed, [{ days: [], changes: (planToday?.changes ?? []).map((c) => ({ ...c, scope: 'once' })) }], 1), planToday?.routine)
        : prescribed && coachPlan ? withPlanNotes(prescribed, planToday?.routine) : prescribed)
      ?? null
    : null
  const planUnknown = !!me && !me.profile.is_coach && (!plan.isFetched || (plan.isError && plan.data === undefined))
  const next = planUnknown ? null : sequence || personalSequence ? planned : planned ?? (planToday?.routine?.individual_edit && !plannedDone ? null : routines ? nextRoutine(routines, recent) : null)
  const onStart = async (routine: Parameters<typeof start>[0]) => {
    setStarting(true)
    try {
      // What the coach (or the program's week) prescribes comes before last time's results.
      await start(routine, { planFirst: !!routine && routine === planned && (coachPlan || routine === fromProgram?.routine) })
    } finally {
      setStarting(false)
    }
  }
  return { routines, isLoading, doneToday, restDay, coachPlan, fromProgram, planned, planToday, byWeek, next, starting, onStart, sequence, sequenceComplete, sequencePending, personalSequence, personalPending, planUnknown, planError: plan.isError, retryPlan: plan.refetch, upcoming }
}

/** "Celo telo ×2" instead of the same name twice when one workout was done again the same day. */
function namesOnce(names: string[]): string {
  const counts = new Map<string, number>()
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1)
  return [...counts].map(([name, n]) => (n > 1 ? `${name} ×${n}` : name)).join(', ')
}

type TodayTraining = ReturnType<typeof useTodayTraining>

function TrainingCard({ training }: { training: TodayTraining }) {
  const { t } = useTranslation()
  const { routines, isLoading, doneToday, restDay, coachPlan, fromProgram, planned, planToday, byWeek, next, starting, onStart, sequence, sequenceComplete, sequencePending, personalSequence, personalPending, planUnknown, planError, retryPlan, upcoming } = training
  const active = useActiveWorkoutRow()
  const [previewing, setPreviewing] = useState(false)
  const progress = active ? setProgress(active.workout) : null
  const trainedToday = doneToday.length > 0 && !planned
  return (
    <>
    <section className="hero-panel" aria-labelledby="today-training-title">
      <span className="topo-layer" aria-hidden />
      <h2 id="today-training-title" className="sr-only">{t('today.training')}</h2>
      {doneToday.length > 0 && (
        <p className="mb-2 inline-flex rounded-full bg-white/12 px-3 py-1 text-sm font-medium text-white">
          ✓{' '}
          {t('today.doneToday', {
            name: namesOnce(doneToday.map((s) => s.name)),
          })}
        </p>
      )}
      {isLoading && <p className="py-2 text-white/70">{t('common.loading')}</p>}
      {active && progress && (
        // A workout already going comes first: continuing it is the main action here.
        <>
          <p className="flex items-center gap-2 text-sm font-medium text-[#a9c4b6]">
            <span aria-hidden className="size-2.5 rounded-full bg-[#5fe3a8]" />
            {t('workout.inProgress')}
          </p>
          <p className="font-display mt-1 text-[32px] leading-tight">{active.workout.name}</p>
          {progress.total > 0 && <p className="mt-1 text-sm text-white/75 tabular-nums">{t('today.activeSets', { done: progress.done, total: progress.total })}</p>}
          <Link to="/trening/aktivan" className="hero-panel-action mt-3 w-full">
            <svg viewBox="0 0 24 24" className="size-4" fill="currentColor" aria-hidden><path d="M7 4.5v15l12-7.5z" /></svg>
            {t('workout.resume')}
          </Link>
          {next && next.name !== active.workout.name && (
            <button type="button" className="hero-panel-link mt-1 w-full justify-center" onClick={() => void onStart(next)} disabled={starting}>
              {t('today.startInstead', { name: next.name })}
            </button>
          )}
        </>
      )}
      {active ? null : next ? (
        <>
          {restDay && doneToday.length === 0 && <p className="mb-2 text-sm text-white/75">{t(coachPlan ? 'today.planRestDay' : fromProgram ? 'today.programRestDay' : 'today.scheduleRestDay')}</p>}
          <p className="text-sm font-medium text-[#a9c4b6]">{trainedToday ? t('today.nextTime') : planned ? (sequence ? t('today.nextWorkout') + ` · ${t('myProgram.week', { week: planToday?.week })}` : fromProgram ? t('today.programWorkout', { week: fromProgram.week }) : t(coachPlan ? 'today.plannedWorkout' : 'today.scheduledWorkout') + (byWeek ? ` · ${t('myProgram.week', { week: planToday?.week })}` : '')) : t('today.nextWorkout')}</p>
          <p className="font-display mt-1 text-[32px] leading-tight">{next.name}</p>
          {next.exercises.length > 0 && (
            <p className="mt-1 truncate text-sm text-white/75">
              {topMuscles(next.exercises).map((m) => t(`muscle.${m}`)).join(', ')}
            </p>
          )}
          {next.exercises.length > 0 && (
            <button type="button" onClick={() => setPreviewing(true)} className="mt-3 flex min-h-11 items-center gap-3 text-left" aria-haspopup="dialog" aria-label={`${t('today.exerciseCount', { count: next.exercises.length })}: ${next.exercises.map((e) => e.exercise.name).join(', ')}`}>
              <span className="flex" aria-hidden>
                {next.exercises.slice(0, 4).map((e, i) => (
                  <span key={`${e.exercise.id}-${i}`} className={`rounded-full ring-2 ring-[#123826] ${i ? '-ml-2.5' : ''}`}>
                    <ExerciseThumb exercise={e.exercise} size="sm" round />
                  </span>
                ))}
              </span>
              <span className="text-sm font-semibold text-white">{t('today.exerciseCount', { count: next.exercises.length })}</span>
              <span aria-hidden className="text-white/60">›</span>
            </button>
          )}
          {/* Already trained today with nothing else planned: the next workout is for next time,
              so it stays available without being the day's main action. */}
          <button type="button" className={trainedToday ? 'hero-panel-link mt-2 w-full justify-center' : 'hero-panel-action mt-3 w-full'} onClick={() => void onStart(next)} disabled={starting}>
            {!trainedToday && <svg viewBox="0 0 24 24" className="size-4" fill="currentColor" aria-hidden><path d="M7 4.5v15l12-7.5z" /></svg>}
            {t(trainedToday ? 'today.startAgain' : 'today.start', { name: next.name })}
          </button>
          <div className="mt-1 flex justify-between">
            <button type="button" className="hero-panel-link" onClick={() => void onStart(null)} disabled={starting}>
              {t('today.emptyWorkout')}
            </button>
            <Link to="/trening" className="hero-panel-link">
              {t('today.allRoutines')}
            </Link>
          </div>
        </>
      ) : planUnknown ? (
        <><p className="text-sm text-white/75">{t(planError ? 'errors.loadFailed' : 'common.loading')}</p>
          {planError && <button type="button" className="hero-panel-action mt-3 w-full" onClick={() => void retryPlan()}>{t('common.retry')}</button>}</>
      ) : sequence || personalSequence ? (
        <><p className="text-sm text-white/75">{t(sequenceComplete ? 'today.assignedComplete' : sequencePending || personalPending ? 'today.assignedSync' : 'trainingHub.assignedUnavailable')}</p>
          <Link to={personalSequence ? "/trening/program" : "/trening/od-trenera"} className="hero-panel-link">{t(personalSequence ? 'trainingHub.program' : 'trainingHub.assignedProgram')}</Link></>
      ) : (
        routines && (
          <>
            <p className="text-sm text-white/75">{t('today.noRoutines')}</p>
            {/* A ready workout is the quickest first step; making one or training freely stay next to it. */}
            <Link to="/trening/predlozi/treninzi" className="hero-panel-action mt-3 w-full">
              {t('today.pickReady')}
            </Link>
            <div className="mt-1 flex justify-between">
              <Link to="/trening/rutine/nova" className="hero-panel-link">
                {t('training.newRoutine')}
              </Link>
              <button type="button" className="hero-panel-link" onClick={() => void onStart(null)} disabled={starting}>
                {t('today.emptyWorkout')}
              </button>
            </div>
          </>
        )
      )}
      {upcoming && !planUnknown && (
        <Link to={`/trening/od-trenera/${upcoming.id}`} className="mt-3 block rounded-2xl bg-white/12 px-3 py-2 text-sm text-white">
          {upcoming.name ? t('today.upcomingPlan', { date: planDate(upcoming.valid_from), name: upcoming.name }) : t('today.upcomingPlanUnnamed', { date: planDate(upcoming.valid_from) })} ›
        </Link>
      )}
    </section>
    {/* Outside the panel, so its dark colours and stacking do not reach the dialog. */}
    {previewing && next && !active && <WorkoutPreview routine={next} starting={starting} onClose={() => setPreviewing(false)} onStart={() => { setPreviewing(false); void onStart(next) }} />}
    </>
  )
}

/**
 * "+ Meal" asks which meal first, so the food search opens for that meal (the one for this time of
 * day leads). The same meals as the day's diary: a switched-off meal still shows when the day's
 * plan has it or it already has food.
 */
function MealChooser({ date, entries, onClose }: { date: string; entries: Pick<DiaryEntry, 'meal'>[]; onClose: () => void }) {
  const { t } = useTranslation()
  const { me } = useAuth()
  const navigate = useNavigate()
  const settings = mealSettings(me?.profile.meals)
  const now = mealForTime(settings, new Date())
  const meals = visibleMeals(settings, entries, usePlannedMeals(date))
  const choose = (meal: MealKey) => {
    onClose()
    navigate(`/ishrana/dodaj?datum=${date}&obrok=${meal}`)
  }
  return (
    <BottomSheet label={t('today.chooseMeal')} title={t('today.chooseMeal')} onClose={onClose}
      initialFocus={(root) => root.querySelector<HTMLElement>('[data-now]')}>
      <ul className="flex flex-col gap-2">
        {meals.map((meal) => (
          <li key={meal.key}>
            <button type="button" data-now={meal.key === now ? '' : undefined} onClick={() => choose(meal.key)}
              className={`flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl px-4 text-left font-semibold active:scale-[.98] ${meal.key === now ? 'bg-brand-soft text-brand-dark' : 'bg-line/50'}`}>
              <span className="min-w-0 truncate">{mealLabel(meal.key, settings, t)}</span>
              {meal.key === now && <span className="shrink-0 text-xs font-medium text-muted">{t('today.mealNow')}</span>}
            </button>
          </li>
        ))}
      </ul>
    </BottomSheet>
  )
}

/** The exercises of today's workout before starting it, with the start right there. */
function WorkoutPreview({ routine, starting, onClose, onStart }: { routine: Routine; starting: boolean; onClose: () => void; onStart: () => void }) {
  const { t } = useTranslation()
  return (
    <BottomSheet label={routine.name} kicker={t('today.exerciseCount', { count: routine.exercises.length })} title={routine.name} onClose={onClose}
      initialFocus={(root) => root.querySelector<HTMLElement>('[data-start]')}>
      <ol className="flex flex-col gap-1">
        {routine.exercises.map((item, index) => (
          <li key={`${item.exercise.id}-${index}`} className="flex min-h-12 items-center gap-3">
            <ExerciseThumb exercise={item.exercise} size="sm" round />
            <span className="min-w-0 flex-1 truncate font-medium">{item.exercise.name}</span>
            {item.sets.length > 0 && <span className="shrink-0 text-sm text-muted tabular-nums">{t('stats.setsCount', { count: item.sets.length })}</span>}
          </li>
        ))}
      </ol>
      <Button data-start className="mt-4 w-full" onClick={onStart} disabled={starting}>{t('today.startWorkout')}</Button>
    </BottomSheet>
  )
}
