import { Capacitor } from '@capacitor/core'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, useNavigate } from 'react-router-dom'

import { BottomSheet } from '../../components/BottomSheet'
import { Button, LoadingScreen, ScreenHeader } from '../../components/ui'
import { getFormatLocale } from '../../lib/format'
import { useNow } from '../../lib/useNow'
import type { Exercise } from '../training/api'
import { ExercisePicker } from '../training/ExercisePicker'
import { bothSides, formatDuration } from '../training/labels'
import { FinishWorkout } from './FinishWorkout'
import {
  confirmSet,
  emptyActiveSet,
  MAX_EXERCISE_NOTES,
  moveExercise,
  newActiveExercise,
  nextInSuperset,
  planSummary,
  previousSet,
  removeExercise,
  replaceExercise,
  replacementLoss,
  rpeLoadRows,
  rpeTargetWeight,
  setExerciseNotes,
  SetInputError,
  setProgress,
  unconfirmedWithValues,
  targetRpe,
  suggestion,
  unconfirmSet,
  updateSet,
  type ActiveExercise,
  type ActiveSet,
  type ActiveWorkout,
  doneVolume,
} from './model'
import { loadPrevious } from './previous'
import { cancelRestEnd, restEndedFeedback, restNotificationAction, scheduleRestEnd } from './restNotification'
import { usePersistentWorkout } from './store'
import { WorkoutNotificationSetting } from './WorkoutNotificationSetting'
import { importNativeRestEdit, nativeWorkoutFeedbackActive, usesAndroidWorkoutNotification } from './nativeWorkoutNotification'
import { unlockWebRestAudio, webRestEnded } from './webRestFeedback'
import { ConfirmSetsHint } from './ConfirmSetsHint'
import { ExerciseSetTimer } from './ExerciseSetTimer'
import { applyExerciseTime, elapsedMs, MAX_TIMER_SECONDS, startExerciseTimer, supportsExerciseTimer, timerSet, timerTarget, toggleExerciseClock, type RunningExerciseTimer } from './exerciseTimer'
import { useQueryClient } from '@tanstack/react-query'
import type { CoachDashboard } from '../coach/api'
import { useMyInstructions } from '../coach/inboxApi'
import { useAuth } from '../../lib/auth'
import { ExerciseHeading } from '../training/ExerciseHeading'
import { ReadinessRow, ReadinessStep } from './ReadinessCard'
import { asksCheckIn, setAsksCheckIn } from './checkInPreference'
import { formatRpe } from './rpe'
import { ExerciseThumb } from '../training/ExerciseImage'
import { formatDecimal } from '../../lib/format'
import { RpeSheet } from './RpeSheet'
import { inputFields, type Field } from './fields'
import { SupersetFrame } from '../training/SupersetFrame'
import { blocks, supersetLabels, supersetRound } from '../training/supersets'

// Match backend WorkoutSessionSerializer boundaries so a finished offline
// workout is never rejected merely for having too many items.
const MAX_SESSION_EXERCISES = 40
const MAX_SESSION_SETS = 20

type Update = (change: (w: ActiveWorkout) => ActiveWorkout) => void

/** Exercise tiles shown above the cards before "+N more" in a long workout. */
const NAV_PREVIEW = 3

export function ActiveWorkoutPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { loaded, row, update, flush, conflict } = usePersistentWorkout()
  const [pickerOpen, setPickerOpen] = useState(false)
  // Card whose exercise is being swapped (picker in "replace" mode).
  const [replaceFor, setReplaceFor] = useState<string | null>(null)
  // Never let a live cross-tab update swap the workout underneath an open
  // finish form (its local feeling/notes belong to the original workout).
  const [finishId, setFinishId] = useState<string | null>(null)
  const [editingCheckIn, setEditingCheckIn] = useState(false)
  const [navOpen, setNavOpen] = useState(false)
  // Bumped when the "ask before each workout" choice changes (it lives in localStorage).
  const [, checkInChoiceChanged] = useState(0)
  // Unconfirmed sets with results: asked before the finish screen (back to the workout, or finish without them).
  const [finishCheck, setFinishCheck] = useState<string | null>(null)
  const now = useNow()
  const workout = row?.workout
  // Whether this workout asks "How are you today?" is settled when it opens: changing the choice on
  // that screen applies to the next workouts and never closes the one the person is answering.
  const [askedAtOpen, setAskedAtOpen] = useState<{ id: string; ask: boolean } | null>(null)
  if (row && workout && askedAtOpen?.id !== workout.id) setAskedAtOpen({ id: workout.id, ask: asksCheckIn(row.ownerId) })
  const [timer, setTimer] = useState<RunningExerciseTimer | null>(null)
  const activeTimer = timer && row?.ownerId === timer.ownerId && timerSet(workout, timer) ? timer : null
  // Discard an invalid selection before rendering, rather than scheduling a second render in an effect.
  if (timer && !activeTimer) setTimer(null)
  // Keep expiry feedback at page level too: reordering a card must not vibrate twice.
  const notifiedTimer = useRef<number | null>(null)
  const timerFinished = !!activeTimer && elapsedMs(activeTimer.clock, now.getTime(), activeTimer.target ?? MAX_TIMER_SECONDS) >= (activeTimer.target ?? MAX_TIMER_SECONDS) * 1000
  useEffect(() => {
    if (!activeTimer || !timerFinished || conflict || notifiedTimer.current === activeTimer.startedAt) return
    notifiedTimer.current = activeTimer.startedAt
    if (activeTimer.target !== null && document.visibilityState === 'visible') void restEndedFeedback().catch(() => undefined)
  }, [activeTimer, timerFinished, conflict])

  // Obaveštenje za kraj pauze prati tajmer: novo vreme -> novo obaveštenje. Otkazuje se samo
  // ako je pauza prekinuta pre kraja (Preskoči, ±15 s); kad istekne, obaveštenje mora da ostane.
  useEffect(() => {
    if (Capacitor.isNativePlatform()) return
    document.addEventListener('click', unlockWebRestAudio, true)
    document.addEventListener('keydown', unlockWebRestAudio, true)
    return () => {
      document.removeEventListener('click', unlockWebRestAudio, true)
      document.removeEventListener('keydown', unlockWebRestAudio, true)
    }
  }, [])

  const restEndsAt = workout?.rest?.endsAt
  const scheduledEnd = useRef<string | null>(null)
  useEffect(() => {
    if (usesAndroidWorkoutNotification()) return // Android observes the saved workout globally.
    const action = restNotificationAction(scheduledEnd.current, restEndsAt, new Date())
    if (action.cancel) void cancelRestEnd()
    if (action.schedule) {
      void scheduleRestEnd(new Date(action.schedule), t('workout.restDoneTitle'), t('workout.restDoneBody'), t('workout.restChannel'))
    }
    scheduledEnd.current = restEndsAt ?? null
  }, [restEndsAt, t])

  if (!loaded) return <LoadingScreen />
  if (!row || !workout) return <Navigate to="/trening" replace />

  if (finishId) {
    if (conflict || workout.id !== finishId) return (
      <div className="mx-auto max-w-xl p-4" role="alert">
        <p>{t('workout.staleWorkout')}</p>
        <Button variant="secondary" onClick={() => navigate('/trening', { replace: true })}>{t('common.retry')}</Button>
      </div>
    )
    return (
      <FinishWorkout key={finishId} workout={workout} ownerId={row.ownerId} flush={flush} onBack={() => setFinishId(null)} onDone={() => navigate('/trening', { replace: true })} />
    )
  }

  // Check-in comes first, on its own screen, until it is skipped or confirmed. A workout
  // already under way (e.g. restored from history) goes straight to the sets.
  // Not asked at all once turned off; it stays one tap away at the top of the workout.
  const ask = asksCheckIn(row.ownerId)
  const askThisTime = askedAtOpen?.id === workout.id ? askedAtOpen.ask : ask
  const needsCheckIn = askThisTime && !workout.checkInDone && !workout.exercises.some((e) => e.sets.some((s) => s.done))
  // A failed save or another tab's edit stops all further writes; say so on every screen.
  const conflictAlert = conflict ? (
    <div role="alert" className="mx-auto max-w-xl rounded-xl bg-danger/10 p-3 text-danger">
      <p>{t('workout.concurrentEdit')}</p>
      <Button variant="secondary" onClick={() => window.location.reload()}>{t('common.retry')}</Button>
    </div>
  ) : null

  if (needsCheckIn || editingCheckIn) {
    const close = () => {
      update((w) => ({ ...w, checkInDone: true }))
      setEditingCheckIn(false)
    }
    return (
      <ReadinessStep
        title={workout.name}
        readiness={workout.readiness}
        editing={editingCheckIn}
        alert={conflictAlert}
        ask={ask}
        onAskChange={(next) => { setAsksCheckIn(row.ownerId, next); checkInChoiceChanged((n) => n + 1) }}
        onChange={(readiness) => update((w) => ({ ...w, readiness }))}
        onBack={() => (editingCheckIn ? setEditingCheckIn(false) : navigate('/trening'))}
        onSkip={() => {
          update((w) => ({ ...w, readiness: undefined, checkInDone: true }))
          setEditingCheckIn(false)
        }}
        onDone={close}
      />
    )
  }

  const addExercises = async (exercises: Exercise[]) => {
    if (workout.exercises.length + exercises.length > MAX_SESSION_EXERCISES) {
      window.alert(t('workout.errors.tooManyExercises', { count: MAX_SESSION_EXERCISES }))
      return
    }
    update((w) => ({ ...w, exercises: [...w.exercises, ...exercises.map(newActiveExercise)] }))
    const missing = exercises.map((e) => e.id).filter((id) => !workout.previous[id])
    const previous = await loadPrevious(missing)
    if (Object.keys(previous).length) update((w) => ({ ...w, previous: { ...w.previous, ...previous } }))
  }

  const replaceWith = async (exerciseKey: string, exercise: Exercise) => {
    try {
      replaceExercise(workout, exerciseKey, exercise) // validate first: the card may have confirmed sets
    } catch (e) {
      if (e instanceof SetInputError) return window.alert(t(e.message))
      throw e
    }
    const item = workout.exercises.find((e) => e.key === exerciseKey)
    const loss = item ? replacementLoss(item, exercise) : null
    // Typed values belong to the old exercise; never drop them without asking.
    if (loss && (loss.enteredSets || loss.resetsSets)) {
      const lines = [
        t('workout.swapConfirm', { from: item!.exercise.name, to: exercise.name }),
        loss.enteredSets ? t('workout.replaceLosesValues', { count: loss.enteredSets }) : null,
        loss.resetsSets ? t('workout.replaceResetsSets') : null,
      ]
      if (!window.confirm(lines.filter(Boolean).join('\n'))) return
    }
    // Another tab could confirm a set meanwhile; then keep the workout as it is.
    update((w) => {
      try {
        return replaceExercise(w, exerciseKey, exercise)
      } catch {
        return w
      }
    })
    if (workout.previous[exercise.id]) return
    const previous = await loadPrevious([exercise.id])
    if (Object.keys(previous).length) update((w) => ({ ...w, previous: { ...w.previous, ...previous } }))
  }

  const labels = supersetLabels(workout.exercises)
  const elapsed = Math.max(0, Math.floor((now.getTime() - new Date(workout.startedAt).getTime()) / 1000))
  const progress = setProgress(workout)

  // With more than NAV_PREVIEW + 1 exercises: the next unfinished ones, then a tile for the rest.
  const unfinished = workout.exercises.filter((item) => item.sets.length === 0 || item.sets.some((set) => !set.done))
  const navCollapsed = !navOpen && workout.exercises.length > NAV_PREVIEW + 1
  const navItems = navCollapsed ? (unfinished.length ? unfinished : workout.exercises).slice(0, NAV_PREVIEW) : workout.exercises
  const hiddenNav = navCollapsed ? workout.exercises.length - navItems.length : 0
  return (
    <div className="min-h-full pb-48">
      {conflictAlert}
      <ScreenHeader
        title={workout.name}
        onBack={() => { setTimer(null); navigate('/trening') }}
        action={
          <Button className="min-h-10 px-4 text-sm" onClick={() => { setTimer(null); if (unconfirmedWithValues(workout) > 0) setFinishCheck(workout.id); else setFinishId(workout.id) }}>
            {t('workout.finish')}
          </Button>
        }
      />
      <div className="mx-auto flex max-w-xl flex-col gap-3 px-4 pt-3">
        <WorkoutNotificationSetting duringWorkout />
        <div className="app-card !px-2 !py-3">
          <dl className="grid grid-cols-3 divide-x divide-line text-center">
            <div>
              <dd className="font-display text-[28px] leading-none tabular-nums">{formatDuration(elapsed)}</dd>
              <dt className="mt-1 text-xs text-muted">{t('workout.durationShort')}</dt>
            </div>
            <div>
              <dd className="font-display text-[28px] leading-none tabular-nums">{formatDecimal(Math.round(doneVolume(workout)))}</dd>
              <dt className="mt-1 text-xs text-muted">{t('workout.volumeShort')}</dt>
            </div>
            <div aria-live="polite">
              <dd className="font-display text-[28px] leading-none tabular-nums">{progress.done}/{progress.total}</dd>
              <dt className="mt-1 text-xs text-muted">{t('workout.setsShort')}</dt>
            </div>
          </dl>
          <div className="mx-2 mt-3 h-1.5 overflow-hidden rounded-full bg-brand-soft" aria-hidden>
            <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} />
          </div>
        </div>
        {workout.exercises.length > 1 && (
          // Two columns that grow downward, none cut at the edge. A long workout first shows the next
          // few exercises and a tile for the rest, so the first set is not pushed off the screen.
          <nav aria-label={t('workout.exerciseNav')} className="grid grid-cols-2 gap-2">
            {navItems.map((item) => {
              const done = item.sets.filter((s) => s.done).length
              const complete = item.sets.length > 0 && done === item.sets.length
              return (
                <button key={item.key} type="button"
                  onClick={() => document.getElementById(`exercise-${item.key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                  className={`flex min-h-14 min-w-0 items-center gap-2 rounded-[22px] border py-1 pl-1 pr-3 text-left active:scale-[.98] ${complete ? 'border-accent/50 bg-accent/10' : 'border-line bg-card'}`}>
                  <ExerciseThumb exercise={item.exercise} size="sm" round />
                  <span className="min-w-0">
                    <span className="line-clamp-2 text-sm font-semibold leading-tight [overflow-wrap:anywhere]">{item.exercise.name}</span>
                    <span className="block text-xs tabular-nums text-muted">{done}/{item.sets.length}</span>
                  </span>
                </button>
              )
            })}
            {hiddenNav > 0 && (
              <button type="button" onClick={() => setNavOpen(true)} aria-expanded={false}
                className="flex min-h-14 items-center justify-center rounded-[22px] border border-dashed border-line bg-card px-3 text-sm font-semibold text-brand-dark active:scale-[.98]">
                {t('workout.moreExercises', { count: hiddenNav })}
              </button>
            )}
            {navOpen && workout.exercises.length > NAV_PREVIEW + 1 && (
              <button type="button" onClick={() => setNavOpen(false)} aria-expanded
                className="flex min-h-14 items-center justify-center rounded-[22px] px-3 text-sm font-semibold text-brand-dark active:scale-[.98]">
                {t('workout.fewerExercises')}
              </button>
            )}
          </nav>
        )}
      </div>

      <div className="mx-auto flex max-w-xl flex-col gap-3 p-4">
        <ConfirmSetsHint ownerId={row.ownerId} />
        <ReadinessRow readiness={workout.readiness} onOpen={() => { setTimer(null); setEditingCheckIn(true) }} />
        {workout.exercises.length === 0 && <p className="py-6 text-center text-muted">{t('workout.noExercises')}</p>}
        {blocks(workout.exercises).map((block) => {
          const cards = block.items.map((item, offset) => {
            const index = block.start + offset
            return (
              <WorkoutExerciseCard
                key={item.key}
                workout={workout}
                item={item}
                superset={labels[index]}
                nextInRound={offset < block.items.length - 1 ? block.items[offset + 1].exercise.name : null}
                isFirst={index === 0}
                isLast={index === workout.exercises.length - 1}
                // The how-to line under the sets is the same on every card; show it once.
                showHint={index === 0}
                update={update}
                timer={activeTimer}
                timerNow={now.getTime()}
                onToggleTimer={() => {
                  if (!activeTimer || conflict) return
                  const at = Date.now()
                  setTimer((current) => current?.startedAt === activeTimer.startedAt ? toggleExerciseClock(current, at) : current)
                }}
                timerDisabled={conflict}
                onStartTimer={(set, target) => {
                  if (activeTimer || conflict || workout.rest) return
                  const next = startExerciseTimer({ ownerId: row.ownerId, workoutId: workout.id, exerciseKey: item.key, exerciseId: item.exercise.id, setKey: set.key, initialDuration: set.duration, setType: set.set_type, target, startedAt: Date.now() })
                  setTimer((current) => current ?? next)
                }}
                onCancelTimer={() => setTimer(null)}
                onApplyTimer={(seconds) => {
                  if (!activeTimer || conflict) return
                  update((w) => applyExerciseTime(w, activeTimer, seconds))
                  setTimer(null)
                }}
                onReplace={() => setReplaceFor(item.key)}
              />
            )
          })
          if (block.items.length < 2) return cards
          return (
            <SupersetFrame key={block.items[0].key} labels={labels.slice(block.start, block.start + block.items.length) as string[]} round={supersetRound(block.items)}>
              {cards}
            </SupersetFrame>
          )
        })}
        <Button variant="secondary" onClick={() => setPickerOpen(true)}>
          {t('workout.addExercise')}
        </Button>
      </div>

      {/* Only for the workout it was opened for: another tab replacing the workout closes it. */}
      {finishCheck === workout.id && (
        <BottomSheet label={t('workout.unconfirmedTitle')} title={t('workout.unconfirmedTitle')} onClose={() => setFinishCheck(null)}>
          <p className="text-sm">{t('workout.unconfirmedWarning', { count: unconfirmedWithValues(workout) })}</p>
          <div className="mt-4 flex flex-col gap-2">
            <Button onClick={() => setFinishCheck(null)}>{t('workout.backToWorkout')}</Button>
            <Button variant="ghost" onClick={() => { const id = finishCheck; setFinishCheck(null); if (id === workout.id) setFinishId(id) }}>{t('workout.finishWithout')}</Button>
          </div>
        </BottomSheet>
      )}
      {workout.rest && <RestTimer id={`${row.ownerId}:${workout.id}`} rest={workout.rest} now={now} update={update} />}
      {pickerOpen && <ExercisePicker onClose={() => setPickerOpen(false)} onAdd={(list) => void addExercises(list)} />}
      {replaceFor && (
        <ExercisePicker
          mode="replace"
          onClose={() => setReplaceFor(null)}
          onAdd={([exercise]) => exercise && void replaceWith(replaceFor, exercise)}
        />
      )}
    </div>
  )
}

function WorkoutExerciseCard({
  workout,
  item,
  superset,
  nextInRound,
  isFirst,
  isLast,
  showHint,
  update,
  timer,
  timerNow,
  onToggleTimer,
  timerDisabled,
  onStartTimer,
  onCancelTimer,
  onApplyTimer,
  onReplace,
}: {
  workout: ActiveWorkout
  item: ActiveExercise
  /** "A1" in a superset, null for an exercise on its own. */
  superset: string | null
  /** Name of the next exercise of the round, null for the last one of a superset or a single exercise. */
  nextInRound: string | null
  isFirst: boolean
  isLast: boolean
  showHint: boolean
  update: Update
  timer: RunningExerciseTimer | null
  timerNow: number
  onToggleTimer: () => void
  timerDisabled: boolean
  onStartTimer: (set: ActiveSet, target: number | null) => void
  onCancelTimer: () => void
  onApplyTimer: (seconds: number) => void
  onReplace: () => void
}) {
  const { t } = useTranslation()
  const [error, setError] = useState<string | null>(null)
  const [rpeFor, setRpeFor] = useState<string | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [notesOpen, setNotesOpen] = useState(false)
  const notesRef = useRef<HTMLTextAreaElement>(null)
  const { exercise } = item
  const m = exercise.measurement
  // RPE fits anything done for reps; for timed or distance work it says little.
  const showRpe = m !== 'duration' && m !== 'distance_duration'
  const rpeSetIndex = rpeFor ? item.sets.findIndex((s) => s.key === rpeFor) : -1
  const rpeSet = rpeSetIndex >= 0 ? item.sets[rpeSetIndex] : null
  const previous = workout.previous[exercise.id]
  const warmup = t('routine.warmupShort')
  const doneSets = item.sets.filter((s) => s.done).length

  const labels = item.sets.reduce<string[]>((acc, s) => {
    const done = acc.filter((l) => l !== warmup).length
    return [...acc, s.set_type === 'warmup' ? warmup : String(done + 1)]
  }, [])

  const nextTimedIndex = supportsExerciseTimer(item) ? item.sets.findIndex((s) => !s.done) : -1
  const nextTimedSet = item.sets[nextTimedIndex]
  const nextTimerTarget = nextTimedSet ? timerTarget(nextTimedSet, previousSet(workout, item, nextTimedIndex)?.duration_seconds) : undefined
  const ownTimer = timer?.exerciseKey === item.key ? timer : null
  const fields = inputFields(m, exercise.load_mode === 'per_side', t, exercise.unilateral)
  const plan = planSummary(item)
  // Where the grey weight comes from, per row, when the plan prescribes RPE instead of a weight.
  const rpeRows = rpeLoadRows(workout, item)
  const rpeDriven = rpeRows.calculated.length > 0 || rpeRows.missing.length > 0

  useEffect(() => {
    if (notesOpen) notesRef.current?.focus()
  }, [notesOpen])

  const toggleDone = (set: ActiveSet) => {
    setError(null)
    if (set.done) return update((w) => unconfirmSet(w, item.key, set.key))
    try {
      // Provera pre upisa: greška se prikazuje, a trening ostaje nepromenjen.
      const after = confirmSet(workout, item.key, set.key, new Date())
      update((w) => confirmSet(w, item.key, set.key, new Date()))
      // A superset goes on with the next exercise of the round, without a rest: bring it into view.
      const next = nextInSuperset(after, item.key, item.sets.findIndex((s) => s.key === set.key))
      if (next) requestAnimationFrame(() => document.getElementById(`exercise-${next.key}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }))
    } catch (e) {
      if (e instanceof SetInputError) setError(t(e.message))
      else throw e
    }
  }

  const addSet = () => {
    if (item.sets.length >= MAX_SESSION_SETS) {
      setError(t('workout.errors.tooManySets', { count: MAX_SESSION_SETS }))
      return
    }
    update((w) => ({
      ...w,
      exercises: w.exercises.map((e) => (e.key === item.key ? { ...e, sets: [...e.sets, emptyActiveSet()] } : e)),
    }))
  }

  const removeSet = (key: string) =>
    update((w) => ({
      ...w,
      exercises: w.exercises.map((e) => (e.key === item.key ? { ...e, sets: e.sets.filter((s) => s.key !== key) } : e)),
    }))

  const act = (action: () => void) => () => {
    setMenuOpen(false)
    action()
  }
  const onRemoveExercise = () => {
    const question = doneSets
      ? t('workout.removeExerciseDoneConfirm', { name: exercise.name, count: doneSets })
      : t('workout.removeExerciseConfirm', { name: exercise.name })
    if (window.confirm(question)) update((w) => removeExercise(w, item.key))
  }

  const { me } = useAuth()
  const athlete = !!me && !me.profile.is_coach
  // The collaboration the app knows (from the cached dashboard, if loaded): undefined = unknown.
  const dashboard = useQueryClient().getQueryData<CoachDashboard>(['coach-dashboard'])
  const knownConnection = dashboard?.role === 'client' ? (dashboard.connection?.id ?? null) : undefined
  const instruction = useMyInstructions(athlete ? me.id : null, knownConnection).data?.get(exercise.id)

  const planText = plan && [
    plan.warmups ? `${plan.warmups} ${warmup}` : null,
    ...plan.groups.map((g) =>
      `${g.count} × ${g.km ? `${g.km} km` : ''}${g.km && g.time ? ' · ' : ''}${g.time ? bothSides(g.time, exercise) : g.km ? '' : g.reps ? bothSides(g.reps, exercise) : '–'}${g.weight ? ` · ${g.weight} kg` : ''}${g.rpe !== null ? ` @ ${formatRpe(g.rpe)}` : ''}`),
  ].filter(Boolean).join(' + ')

  return (
    <section id={`exercise-${item.key}`} className="app-card scroll-mt-20 !p-3">
      <div className="flex items-start gap-1 px-1">
        <ExerciseHeading exercise={exercise} superset={superset} large>
          <p className="mt-0.5 text-xs font-semibold tabular-nums text-brand-dark">{t('workout.setsProgress', { done: doneSets, total: item.sets.length })}</p>
          {exercise.unilateral && <p className="text-xs text-muted">{t('routine.perSideHint')}</p>}
          {nextInRound && <p className="text-xs font-semibold text-brand-dark">{t('routine.superset.noRest', { next: nextInRound })}</p>}
          {previous && (
            <p className="text-xs text-muted">
              {t('workout.lastTime', { date: new Date(previous.started_at).toLocaleDateString(getFormatLocale(), { day: 'numeric', month: 'long' }) })}
            </p>
          )}
        </ExerciseHeading>
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label={t('workout.exerciseMenu', { name: exercise.name })}
          aria-haspopup="dialog"
          className="-mr-1 flex size-11 shrink-0 items-center justify-center rounded-full text-muted active:bg-line"
        >
          <svg viewBox="0 0 24 24" className="size-5" fill="currentColor" aria-hidden>
            <circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" />
          </svg>
        </button>
      </div>

      {instruction && (
        <p className="mt-2 whitespace-pre-wrap rounded-xl bg-brand-soft px-3 py-2 text-sm text-brand-dark">
          <span className="font-semibold">{t('workout.coachInstruction')}:</span> {instruction}
        </p>
      )}

      {(planText || rpeDriven) && (
        <div className="mt-2 flex flex-col gap-0.5 rounded-xl bg-surface px-3 py-2 text-xs">
          {planText && (
            <p>
              <span className="font-semibold text-muted">{t('workout.plan')}</span>{' '}
              <span className="font-semibold tabular-nums">{planText}</span>
            </p>
          )}
          {rpeRows.calculated.length > 0 && rpeRows.e1rm !== null && (
            <p className="text-muted">
              {t('workout.rpeLoadSource', {
                count: rpeRows.calculated.length,
                sets: rpeRows.calculated.map((i) => labels[i]).join(', '),
                e1rm: formatDecimal(Math.round(rpeRows.e1rm * 10) / 10),
              })}
            </p>
          )}
          {rpeRows.missing.length > 0 && (
            <p className="text-muted">
              {rpeRows.e1rm === null
                ? t('workout.rpeLoadMissing')
                : t('workout.rpeLoadOffChart', { count: rpeRows.missing.length, sets: rpeRows.missing.map((i) => labels[i]).join(', ') })}
            </p>
          )}
        </div>
      )}

      {(notesOpen || item.notes) && (
        <label className="mt-2 block px-1">
          <span className="text-xs font-medium text-muted">{t('workout.exerciseNotes')}</span>
          <textarea
            ref={notesRef}
            value={item.notes}
            onChange={(e) => update((w) => setExerciseNotes(w, item.key, e.target.value))}
            onBlur={() => setNotesOpen(false)}
            rows={2}
            maxLength={MAX_EXERCISE_NOTES}
            placeholder={t('workout.exerciseNotesPlaceholder')}
            className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-brand focus:bg-card"
          />
        </label>
      )}

      <div
        className="mt-3 grid items-center gap-x-1.5 gap-y-2"
        style={{ gridTemplateColumns: `2.25rem repeat(${fields.length}, minmax(0, 1fr))${showRpe ? ' 2.6rem' : ''} 2.75rem` }}
      >
        <span className="text-center text-[11px] font-medium text-muted">{t('routine.set')}</span>
        {fields.map((f) => (
          <span key={f.field} className="text-center text-[11px] font-medium text-muted">
            {f.label}
          </span>
        ))}
        {showRpe && <span className="text-center text-[11px] font-medium text-muted">{t('rpe.col')}</span>}
        <span className="text-center text-[11px] font-medium text-muted">{t('workout.colDone')}</span>

        {item.sets.map((set, index) => {
          const hint = suggestion(workout, item, index)
          return (
            <SetRow
              key={set.key}
              label={labels[index]}
              exerciseName={exercise.name}
              set={set}
              fields={fields}
              hint={hint}
              hintFromRpe={rpeTargetWeight(workout, item, index)?.weight != null}
              showRpe={showRpe}
              onOpenRpe={() => setRpeFor(set.key)}
              onToggleType={() => update((w) => updateSet(w, item.key, set.key, { set_type: set.set_type === 'warmup' ? 'working' : 'warmup' }))}
              onChange={(patch) => update((w) => updateSet(w, item.key, set.key, patch))}
              onToggleDone={() => toggleDone(set)}
              onRemove={() => window.confirm(t('workout.removeSetConfirm', { n: labels[index] })) && removeSet(set.key)}
            />
          )
        })}
      </div>

      {ownTimer ? (
        <ExerciseSetTimer key={ownTimer.startedAt} target={ownTimer.target} clock={ownTimer.clock} now={timerNow} onToggle={onToggleTimer} label={labels[item.sets.findIndex((s) => s.key === ownTimer.setKey)]} unilateral={!!exercise.unilateral} disabled={timerDisabled} onApply={onApplyTimer} onCancel={onCancelTimer} />
      ) : nextTimedSet && nextTimerTarget !== undefined && !timer && (
        <Button type="button" variant="secondary" className="mt-3 w-full" disabled={timerDisabled || !!workout.rest} onClick={() => onStartTimer(nextTimedSet, nextTimerTarget)}>
          {t(nextTimerTarget === null ? 'workout.exerciseTimer.startStopwatch' : 'workout.exerciseTimer.startCountdown', { n: labels[nextTimedIndex], time: nextTimerTarget === null ? '' : formatDuration(nextTimerTarget) })}
        </Button>
      )}

      {error && (
        <p role="alert" className="mt-2 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
      <button type="button" onClick={addSet} className="mt-2 min-h-11 w-full rounded-xl text-sm font-semibold text-brand-dark active:bg-brand-soft">
        {t('routine.addSet')}
      </button>
      {showHint && <p className="px-1 text-xs text-muted">{t('workout.setHint')}</p>}
      {rpeSet && (
        <RpeSheet
          title={`${exercise.name} · ${t('routine.set')} ${labels[rpeSetIndex]}`}
          value={rpeSet.rpe ?? null}
          target={targetRpe(rpeSet)}
          onPick={(rpe) => {
            update((w) => updateSet(w, item.key, rpeSet.key, { rpe }))
            setRpeFor(null)
          }}
          onClose={() => setRpeFor(null)}
        />
      )}
      {menuOpen && (
        <BottomSheet label={t('workout.exerciseMenu', { name: exercise.name })} kicker={exercise.name} title={t('workout.exerciseActions')} onClose={() => setMenuOpen(false)}>
          <ul className="mt-3 flex flex-col gap-1.5">
            <MenuItem onClick={act(() => setNotesOpen(true))} label={item.notes ? t('workout.editNotes') : t('workout.addNotes')} />
            <MenuItem
              onClick={act(onReplace)}
              label={t('workout.replaceExercise')}
              disabled={doneSets > 0}
              detail={doneSets > 0 ? t('workout.errors.replaceDone') : t('workout.replaceExerciseHint')}
            />
            <MenuItem onClick={act(() => update((w) => moveExercise(w, item.key, -1)))} label={t('workout.moveUp')} disabled={isFirst} />
            <MenuItem onClick={act(() => update((w) => moveExercise(w, item.key, 1)))} label={t('workout.moveDown')} disabled={isLast} />
            <MenuItem onClick={act(onRemoveExercise)} label={t('workout.removeExercise')} danger />
          </ul>
        </BottomSheet>
      )}
    </section>
  )
}

function MenuItem({ label, detail, onClick, disabled, danger }: { label: string; detail?: string; onClick: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        className={`flex min-h-12 w-full flex-col justify-center rounded-xl bg-card px-4 py-2 text-left ring-1 ring-line/70 active:bg-brand-soft disabled:opacity-50 ${danger ? 'text-danger' : ''}`}
      >
        <span className="font-semibold">{label}</span>
        {detail && <span className="text-xs font-normal text-muted">{detail}</span>}
      </button>
    </li>
  )
}

function SetRow({
  label,
  exerciseName,
  set,
  fields,
  hint,
  hintFromRpe,
  showRpe,
  onOpenRpe,
  onToggleType,
  onChange,
  onToggleDone,
  onRemove,
}: {
  label: string
  /** Every card has a set 1: screen readers hear which exercise a control belongs to. */
  exerciseName: string
  set: ActiveSet
  fields: Field[]
  hint: Record<Field['field'], string>
  hintFromRpe: boolean
  showRpe: boolean
  onOpenRpe: () => void
  onToggleType: () => void
  onChange: (patch: Partial<ActiveSet>) => void
  onToggleDone: () => void
  onRemove: () => void
}) {
  const { t } = useTranslation()
  const isWarmup = set.set_type === 'warmup'

  return (
    <>
      <button
        type="button"
        onClick={onToggleType}
        // Dugo držanje (Android šalje "contextmenu") briše seriju; retko je potrebno, pa ne zauzima mesto u redu.
        onContextMenu={(e) => {
          e.preventDefault()
          onRemove()
        }}
        aria-label={`${isWarmup ? t('routine.warmupAria') : t('routine.setAria', { n: label })}, ${exerciseName}`}
        className={`min-h-11 rounded-xl text-sm font-bold tabular-nums ${isWarmup ? 'bg-[#b58a14]/15 text-ink' : set.done ? 'bg-accent/15 text-brand-dark' : 'bg-surface'}`}
      >
        {label}
      </button>
      {fields.map((f) => (
        <input
          key={f.field}
          value={set[f.field]}
          onChange={(e) => onChange({ [f.field]: e.target.value })}
          placeholder={hint[f.field]}
          inputMode={f.inputMode}
          aria-label={t('workout.setFieldAria', { field: f.label, n: label, exercise: exerciseName })}
          title={hintFromRpe && f.field === 'weight' ? t('rpe.fromRpe') : undefined}
          disabled={set.done}
          className="min-h-11 w-full min-w-0 rounded-xl border border-line bg-surface px-1 text-center text-base font-medium tabular-nums outline-none placeholder:text-muted/60 focus:border-brand focus:bg-card focus:ring-2 focus:ring-brand/20 disabled:border-transparent disabled:bg-accent/10 disabled:font-semibold disabled:text-ink"
        />
      ))}
      {showRpe && (
        // Stays tappable after ✓: RPE is usually known only once the set is done.
        <button
          type="button"
          onClick={onOpenRpe}
          aria-label={`${t('rpe.setAria', { n: label })}, ${exerciseName}`}
          className={`min-h-11 rounded-xl text-sm tabular-nums ${
            typeof set.rpe === 'number'
              ? 'bg-accent/15 font-bold text-ink ring-1 ring-accent/40'
              : 'bg-surface text-muted ring-1 ring-line'
          }`}
        >
          {typeof set.rpe === 'number' ? formatRpe(set.rpe) : targetRpe(set) !== null ? `@${formatRpe(targetRpe(set)!)}` : '–'}
        </button>
      )}
      <button
        type="button"
        onClick={onToggleDone}
        aria-pressed={set.done}
        aria-label={`${set.done ? t('workout.unconfirmAria', { n: label }) : t('workout.confirmAria', { n: label })}, ${exerciseName}`}
        className="flex min-h-11 items-center justify-center rounded-lg"
      >
        {/* Not confirmed: an empty box. Confirmed: a filled box with a check. */}
        <span
          data-confirmed={set.done ? 'true' : 'false'}
          className={`flex size-9 items-center justify-center rounded-full border-2 transition-colors ${set.done ? 'border-accent bg-accent text-white' : 'border-line bg-card'}`}
        >
          {set.done && (
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M5 12l5 5 9-10" />
            </svg>
          )}
        </span>
      </button>
    </>
  )
}

function RestTimer({ id, rest, now, update }: { id: string; rest: NonNullable<ActiveWorkout['rest']>; now: Date; update: Update }) {
  const { t } = useTranslation()
  const remaining = Math.ceil((new Date(rest.endsAt).getTime() - now.getTime()) / 1000)
  const finished = remaining <= 0

  useEffect(() => {
    if (!finished) return
    let alive = true
    const expire = async () => {
      if (usesAndroidWorkoutNotification() && await importNativeRestEdit(id, rest.endsAt)) return
      if (!alive) return
      if (!Capacitor.isNativePlatform()) {
        void webRestEnded(id, rest.endsAt, t('workout.restDoneTitle'), t('workout.restDoneBody'))
      } else if (!nativeWorkoutFeedbackActive(rest.endsAt)) {
        void restEndedFeedback()
      }
      update((w) => w.rest?.endsAt === rest.endsAt ? { ...w, rest: null } : w)
    }
    void expire()
    return () => { alive = false }
  }, [finished, id, rest.endsAt, t, update])

  const shift = (seconds: number) =>
    update((w) =>
      w.rest ? { ...w, rest: { ...w.rest, endsAt: new Date(new Date(w.rest.endsAt).getTime() + seconds * 1000).toISOString() } } : w,
    )

  const progress = Math.min(1, Math.max(0, remaining / rest.totalSeconds))
  return (
    <div className="pb-safe fixed inset-x-0 bottom-0 z-20 px-3 pb-3" role="timer" aria-live="off">
      <div className="hero-panel mx-auto flex max-w-xl items-center gap-2 !rounded-3xl !p-3">
        <div className="min-w-0 flex-1 pl-1">
          <p className="text-sm font-medium text-[#a9c4b6]">{t('workout.rest')}</p>
          <p className="font-display text-3xl leading-none text-white tabular-nums">
            {formatDuration(Math.max(0, remaining))} <span className="sr-only">{t('workout.restLeft')}</span>
          </p>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/15" aria-hidden>
            <div className="h-full rounded-full bg-[#5fe3a8] transition-[width] duration-1000 ease-linear" style={{ width: `${progress * 100}%` }} />
          </div>
        </div>
        <button type="button" className="min-h-11 rounded-full bg-white/12 px-3 text-sm font-semibold text-white active:bg-white/20" onClick={() => shift(-15)}>
          {t('workout.minus15')}
        </button>
        <button type="button" className="min-h-11 rounded-full bg-white/12 px-3 text-sm font-semibold text-white active:bg-white/20" onClick={() => shift(15)}>
          {t('workout.plus15')}
        </button>
        <button type="button" className="hero-panel-action !min-h-11 px-4 text-sm" onClick={() => update((w) => ({ ...w, rest: null }))}>
          {t('workout.skipRest')}
        </button>
      </div>
    </div>
  )
}
