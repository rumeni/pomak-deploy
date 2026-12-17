import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate, useParams } from 'react-router-dom'

import { Button, EmptyState, FormError, LoadingScreen, ScreenHeader } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { useAskBeforeBack, useCloseOnBack, useReturnTo } from '../../lib/backNavigation'
import { useUnsavedWarning } from '../../lib/useUnsavedWarning'
import { useDeleteRoutine, useDuplicateRoutine, useRoutine, useSaveRoutine, type Exercise, type Routine } from './api'
import {
  DraftError,
  MAX_ROUTINE_EXERCISES,
  MAX_ROUTINE_SETS,
  draftToPayload,
  emptySet,
  newDraftExercise,
  newRoutineDraft,
  routineToDraft,
  type DraftExercise,
  type DraftSet,
  type RoutineDraft,
} from './draft'
import { useAuth } from '../../lib/auth'
import { routineFeedbackState } from './routineFeedbackState'
import { commonWorkingTarget, resizeSharedSets, updateSharedTarget } from './studioSets'
import { ExercisePicker } from './ExercisePicker'
import { REST_OPTIONS, formatDuration } from './labels'
import { WorkoutSummary } from './WorkoutSummary'
import { ExerciseHeading } from './ExerciseHeading'
import { formatRpe, parseRpe, rpeChoices } from '../workout/rpe'
import { SupersetFrame } from './SupersetFrame'
import { blocks, canLink, linkedWithNext, moveItem, removeItem, renumber, supersetLabels, toggleLink } from './supersets'

type T = ReturnType<typeof useTranslation>['t']

export function RoutineEditorPage() {
  const { t } = useTranslation()
  const { id } = useParams()
  const { data: routine, isLoading, isError } = useRoutine(id)

  if (id && isLoading) return <LoadingScreen />
  if (id && (isError || !routine)) return <p className="p-6 text-center text-danger">{t('routine.notFound')}</p>

  if (routine?.from_coach) return <CoachWorkout routine={routine} />

  // key: posle učitavanja rutine nacrt kreće iznova od podataka sa servera.
  return <Editor key={routine?.id ?? 'new'} initial={routine ? routineToDraft(routine) : newRoutineDraft()} />
}

/** A workout the coach set: shown as it is; the athlete can make a copy of his own to change. */
function CoachWorkout({ routine }: { routine: Routine }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const duplicate = useDuplicateRoutine()
  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={routine.name} onBack={() => navigate(-1)} />
      <div className="mx-auto flex max-w-xl flex-col gap-3 p-4">
        <p className="rounded-xl bg-brand-soft p-3 text-sm text-brand-dark">{t('routine.fromCoachNote')}</p>
        {routine.notes && <p className="whitespace-pre-line text-sm">{routine.notes}</p>}
        <section className="app-card !py-2"><WorkoutSummary exercises={routine.exercises} /></section>
        <FormError message={duplicate.isError ? errorMessage(duplicate.error) : null} />
        <Button
          variant="secondary" disabled={duplicate.isPending}
          onClick={() => duplicate.mutate(routine.id, { onSuccess: (copy) => navigate(`/trening/rutine/${copy.id}`, { replace: true, state: location.state }) })}
        >{t('routine.ownCopy')}</Button>
      </div>
    </div>
  )
}

function Editor({ initial }: { initial: RoutineDraft }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const goBackTo = useReturnTo()
  const { me } = useAuth()
  const location = useLocation()
  // Opened from the coach space (Programs) or a training screen: go back there.
  const from = (location.state as { from?: string } | null)?.from
  const returnTo = from?.startsWith('/trener/programi') || from?.startsWith('/trening/') ? from : '/trening'
  const [draft, setDraft] = useState(initial)
  const [initialFingerprint] = useState(() => JSON.stringify(initial))
  const dirty = JSON.stringify(draft) !== initialFingerprint
  const confirmLeave = useUnsavedWarning(dirty)
  const allowLeaving = useAskBeforeBack(dirty, t('common.leaveUnsaved'))
  const leave = () => confirmLeave(() => { allowLeaving(); navigate(-1) })
  // The phone's back button asks too, instead of silently dropping an unsaved workout.
  useCloseOnBack(leave, dirty)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const save = useSaveRoutine()
  const remove = useDeleteRoutine()
  const duplicate = useDuplicateRoutine()

  const updateExercise = (key: string, change: (e: DraftExercise) => DraftExercise) =>
    setDraft((d) => ({ ...d, exercises: d.exercises.map((e) => (e.key === key ? change(e) : e)) }))

  const move = (index: number, delta: -1 | 1) => setDraft((d) => ({ ...d, exercises: moveItem(d.exercises, index, delta) }))
  const labels = supersetLabels(draft.exercises)

  const addExercises = (exercises: Exercise[], group = false) => {
    if (draft.exercises.length + exercises.length > MAX_ROUTINE_EXERCISES) {
      setError(t('routine.errors.tooManyExercises', { count: MAX_ROUTINE_EXERCISES }))
      return
    }
    setError(null)
    setDraft(d => {
      const added = exercises.map(newDraftExercise)
      const groupId = Math.max(0, ...d.exercises.map(e => e.superset ?? 0)) + 1
      const grouped = group && added.length >= 2 && added.length <= 3
        ? added.map(e => ({ ...e, superset: groupId })) : added
      return { ...d, exercises: renumber([...d.exercises, ...grouped]) }
    })
  }

  const onSave = () => {
    if (save.isPending || remove.isPending || duplicate.isPending) return
    setError(null)
    try {
      const body = draftToPayload(draft)
      save.mutate({ isNew: draft.isNew, body }, {
        // A workout made for a day of the program is put on that day there.
        onSuccess: (saved) => {
          allowLeaving()
          goBackTo(returnTo, { ...routineFeedbackState(me?.id, returnTo, body.name), ...(draft.isNew ? { createdRoutineId: saved.id } : {}) })
        },
      })
    } catch (e) {
      if (e instanceof DraftError) setError(t(`routine.errors.${e.key}`, e.params))
      else throw e
    }
  }

  const onDelete = () => {
    if (!window.confirm(t('routine.confirmDelete', { name: draft.name }))) return
    remove.mutate(draft.id, { onSuccess: () => { allowLeaving(); goBackTo(returnTo, null) } })
  }

  const onDuplicate = () =>
    duplicate.mutate(draft.id, { onSuccess: (copy) => navigate(`/trening/rutine/${copy.id}`, { replace: true, state: location.state }) })

  const serverError = save.error ?? remove.error ?? duplicate.error


  return (
    <div className="min-h-full pb-44">
      <ScreenHeader
        title={draft.isNew ? t('routine.newTitle') : t('routine.editTitle')}
        onBack={leave}
        action={
          <Button size="sm" onClick={onSave} disabled={save.isPending || remove.isPending || duplicate.isPending}>
            {save.isPending ? t('common.saving') : t('common.save')}
          </Button>
        }
      />

      <fieldset disabled={save.isPending || remove.isPending || duplicate.isPending} className="mx-auto flex min-w-0 max-w-xl flex-col gap-3 p-4">
        <input
          value={draft.name}
          onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
          placeholder={t('routine.namePlaceholder')}
          aria-label={t('routine.nameAria')}
          maxLength={100}
          className="min-h-14 w-full rounded-xl border border-line bg-card px-4 text-xl font-semibold outline-none focus:border-brand"
        />

        {draft.exercises.length > 0 && <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-xl bg-card px-4 py-3 text-sm text-muted ring-1 ring-line">
          <span>{t('training.exercises', { count: draft.exercises.length })}</span>
          <span>{t('training.workingSets', { count: draft.exercises.reduce((n, e) => n + e.sets.filter(s => s.set_type === 'working').length, 0) })}</span>
        </div>}
        {draft.exercises.length === 0 && (
          <EmptyState title={t('routine.noExercises')} text={t('routine.noExercisesText')} />
        )}

        {blocks(draft.exercises).map((block, blockIndex) => {
          const cards = block.items.map((item, offset) => {
            const index = block.start + offset
            const next = block.items[offset + 1]
            return (
              <div key={item.key} className="flex flex-col gap-2">
                <ExerciseCard
                  item={item}
                  superset={labels[index]}
                  // Inside a superset only the last exercise rests (after the whole round).
                  nextInSuperset={next ? next.exercise.name : null}
                  isFirst={index === 0}
                  isLast={index === draft.exercises.length - 1}
                  onChange={(change) => updateExercise(item.key, change)}
                  onMove={(delta) => move(index, delta)}
                  onRemove={() => setDraft((d) => ({ ...d, exercises: removeItem(d.exercises, d.exercises.findIndex((e) => e.key === item.key)) }))}
                />
                {next && (
                  <LinkButton linked first={item.exercise.name} second={next.exercise.name} onClick={() => setDraft((d) => ({ ...d, exercises: toggleLink(d.exercises, index) }))} />
                )}
              </div>
            )
          })
          const end = block.start + block.items.length - 1
          const after = draft.exercises[end + 1]
          return (
            <div key={block.items[0].key} className="flex flex-col gap-2">
              {block.items.length > 1 ? <SupersetFrame labels={labels.slice(block.start, end + 1) as string[]}>{cards}</SupersetFrame> : cards}
              {after && canLink(draft.exercises, end) && !linkedWithNext(draft.exercises, end) && (
                <LinkButton linked={false} first={draft.exercises[end].exercise.name} second={after.exercise.name} onClick={() => setDraft((d) => ({ ...d, exercises: toggleLink(d.exercises, end) }))} />
              )}
              {/* Until the workout has a superset, say once what joining does. */}
              {blockIndex === 0 && after && !draft.exercises.some((e) => e.superset != null) && (
                <p className="mx-auto max-w-sm px-4 text-center text-xs text-muted">{t('routine.superset.hint')}</p>
              )}
            </div>
          )
        })}

        <Button variant="secondary" onClick={() => setPickerOpen(true)}>
          {t('routine.addExercises')}
        </Button>

        <FormError message={error ?? (serverError ? errorMessage(serverError) : null)} />

        {!draft.isNew && (
          <div className="mt-6 flex flex-col gap-2 border-t border-line pt-4">
            <Button variant="ghost" onClick={onDuplicate} disabled={duplicate.isPending}>
              {t('routine.duplicate')}
            </Button>
            <Button variant="ghost" className="text-danger" onClick={onDelete} disabled={remove.isPending}>
              {t('routine.delete')}
            </Button>
          </div>
        )}
      </fieldset>

      {pickerOpen && <ExercisePicker onClose={() => setPickerOpen(false)} onAdd={addExercises} onAddGroup={exercises => addExercises(exercises, true)} />}
    </div>
  )
}

/** Between two cards: join them as a superset, or split a superset there. */
function LinkButton({ linked, first, second, onClick }: { linked: boolean; first: string; second: string; onClick: () => void }) {
  const { t } = useTranslation()
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={t(linked ? 'routine.superset.unlinkAria' : 'routine.superset.linkAria', { first, second })}
      className="mx-auto flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-muted ring-1 ring-line active:bg-brand-soft"
    >
      <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {/* Two halves of a chain: apart to split, joined by a bar to link. */}
        <path d={linked ? 'M9 17H7a5 5 0 010-10h2M15 7h2a5 5 0 010 10h-2' : 'M9 17H7a5 5 0 010-10h2M15 7h2a5 5 0 010 10h-2M8 12h8'} />
      </svg>
      {t(linked ? 'routine.superset.unlink' : 'routine.superset.link')}
    </button>
  )
}

function ExerciseCard({
  item,
  superset,
  nextInSuperset,
  isFirst,
  isLast,
  onChange,
  onMove,
  onRemove,
}: {
  item: DraftExercise
  /** "A1" when the exercise is in a superset. */
  superset: string | null
  /** Name of the next exercise of the same superset; null for the last one or a single exercise. */
  nextInSuperset: string | null
  isFirst: boolean
  isLast: boolean
  onChange: (change: (e: DraftExercise) => DraftExercise) => void
  onMove: (delta: -1 | 1) => void
  onRemove: () => void
}) {
  const { t } = useTranslation()
  const [limitError, setLimitError] = useState<string | null>(null)
  const { exercise } = item
  const shared = commonWorkingTarget(item.sets)
  // An individual-set editor must not disappear mid-keystroke if values briefly match.
  const [detailed, setDetailed] = useState(() => shared === null || !!shared.rpe)
  const quick = !detailed && shared !== null && !shared.rpe
  const m = exercise.measurement
  const columns = setColumns(exercise, t)
  // Target intensity (e.g. 3 × 5 @ RPE 8) for anything counted in reps.
  const showRpe = m !== 'duration' && m !== 'distance_duration'
  const warmup = t('routine.warmupShort')

  const updateSet = (key: string, patch: Partial<DraftSet>) =>
    onChange((e) => ({ ...e, sets: e.sets.map((s) => (s.key === key ? { ...s, ...patch } : s)) }))

  const addSet = () => {
    if (item.sets.length >= MAX_ROUTINE_SETS) {
      setLimitError(t('routine.errors.tooManySets', { count: MAX_ROUTINE_SETS }))
      return
    }
    setLimitError(null)
    onChange((e) => {
      // Nova serija preuzima vrednosti poslednje radne serije: najčešće su iste.
      const last = [...e.sets].reverse().find((s) => s.set_type === 'working')
      return { ...e, sets: [...e.sets, last ? { ...last, key: emptySet().key } : emptySet()] }
    })
  }

  // Radne serije se numerišu 1, 2, 3…; zagrevanje (Z / W) ne ulazi u brojanje.
  const labels = item.sets.reduce<string[]>((acc, s) => {
    const done = acc.filter((l) => l !== warmup).length
    return [...acc, s.set_type === 'warmup' ? warmup : String(done + 1)]
  }, [])

  return (
    <section className="rounded-2xl bg-card p-3 shadow-sm ring-1 ring-line/60">
      <div className="flex items-start gap-2">
        <ExerciseHeading exercise={exercise} superset={superset}>
          {exercise.load_mode === 'per_side' && <p className="text-xs text-muted">{t('routine.perDumbbell')}</p>}
          {exercise.unilateral && <p className="text-xs text-muted">{t('routine.perSideHint')}</p>}
        </ExerciseHeading>
        <IconButton label={t('routine.moveUp')} disabled={isFirst} onClick={() => onMove(-1)} path="M6 15l6-6 6 6" />
        <IconButton label={t('routine.moveDown')} disabled={isLast} onClick={() => onMove(1)} path="M6 9l6 6 6-6" />
        <IconButton label={t('routine.removeExercise')} onClick={onRemove} path="M6 6l12 12M18 6L6 18" />
      </div>

      {nextInSuperset ? (
        <p className="mt-2 px-1 text-sm text-muted">{t('routine.superset.noRest', { next: nextInSuperset })}</p>
      ) : (
      <label className="mt-2 flex items-center gap-2 px-1 text-sm text-muted">
        {superset ? t('routine.superset.restAfter') : t('routine.rest')}
        <select
          value={item.rest_seconds ?? ''}
          onChange={(e) => { const value = e.target.value; onChange((x) => ({ ...x, rest_seconds: value === '' ? null : Number(value) })) }}
          className="min-h-10 rounded-lg border border-line bg-surface px-2 text-sm font-medium text-ink outline-none focus:border-brand"
        >
          <option value="">{t('routine.restUnspecified')}</option>
          {item.rest_seconds !== null && !REST_OPTIONS.includes(item.rest_seconds) && <option value={item.rest_seconds}>{formatDuration(item.rest_seconds)}</option>}
          {REST_OPTIONS.map((s) => (
            <option key={s} value={s}>
              {s ? formatDuration(s) : t('routine.noRest')}
            </option>
          ))}
        </select>
      </label>
      )}

      {quick && shared ? (
        <div className="mt-3 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium">{t('routine.studioSets')}</span>
            <div className="flex items-center gap-2">
              <IconButton label={t('routine.studioLess')} path="M6 12h12" disabled={item.sets.length <= 1} onClick={() => onChange(e => ({ ...e, sets: resizeSharedSets(e.sets, e.sets.length - 1) }))} />
              <span className="min-w-8 text-center text-lg font-semibold tabular-nums">{item.sets.length}</span>
              <IconButton label={t('routine.studioMore')} path="M6 12h12M12 6v12" disabled={item.sets.length >= MAX_ROUTINE_SETS} onClick={() => onChange(e => ({ ...e, sets: resizeSharedSets(e.sets, e.sets.length + 1) }))} />
            </div>
          </div>
          <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }}>
            {columns.map(col => <label key={col.field} className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted">
              {col.label}
              <input value={shared[col.field]} inputMode={col.inputMode} placeholder={col.placeholder}
                onChange={e => { const value = e.target.value; onChange(x => ({ ...x, sets: updateSharedTarget(x.sets, { [col.field]: value }) })) }}
                className="min-h-12 min-w-0 w-full rounded-lg border border-line bg-surface px-2 text-center text-base text-ink outline-none focus:border-brand" />
            </label>)}
          </div>
          <p className="text-xs text-muted">{t('routine.studioSharedHint')}</p>
          <button type="button" onClick={() => setDetailed(true)} className="min-h-11 rounded-lg text-sm font-semibold text-brand-dark active:bg-brand-soft">{t('routine.studioDetails')}</button>
        </div>
      ) : <>
      {shared && !shared.rpe && <button type="button" onClick={() => setDetailed(false)} className="mt-2 min-h-11 w-full rounded-lg text-sm font-semibold text-brand-dark">{t('routine.studioSimple')}</button>}
      <div
        className="mt-3 grid gap-x-2 gap-y-2"
        style={{ gridTemplateColumns: `2.75rem repeat(${columns.length}, minmax(0, 1fr))${showRpe ? ' 3.75rem' : ''} 2.5rem` }}
      >
        <span className="text-center text-xs font-medium text-muted">{t('routine.set')}</span>
        {columns.map((c) => (
          <span key={c.field} className="text-center text-xs font-medium text-muted">
            {c.label}
          </span>
        ))}
        {showRpe && <span className="text-center text-xs font-medium text-muted">{t('rpe.targetCol')}</span>}
        <span />

        {item.sets.map((s, i) => {
          const isWarmup = s.set_type === 'warmup'
          return (
            <SetRow
              key={s.key}
              label={labels[i]}
              isWarmup={isWarmup}
              set={s}
              columns={columns}
              showRpe={showRpe}
              onToggleType={() => updateSet(s.key, { set_type: isWarmup ? 'working' : 'warmup' })}
              onChange={(patch) => updateSet(s.key, patch)}
              onRemove={() => onChange((e) => ({ ...e, sets: e.sets.filter((x) => x.key !== s.key) }))}
            />
          )
        })}
      </div>

      <button type="button" onClick={addSet} className="mt-2 min-h-11 w-full rounded-xl text-sm font-semibold text-brand-dark active:bg-brand-soft">
        {t('routine.addSet')}
      </button>
      {limitError && <p role="alert" className="px-2 text-sm text-danger">{limitError}</p>}
      {showRpe && (
        <p className="px-1 text-xs text-muted">{t('routine.hint')} {t('rpe.routineHint')}</p>
      )}
      </>}
    </section>
  )
}

type Column = { field: 'reps' | 'weight' | 'duration' | 'distance'; label: string; placeholder: string; inputMode: 'numeric' | 'decimal' | 'text' }

function setColumns(exercise: Exercise, t: T): Column[] {
  // Oznaka u praznom polju ne sme da liči na upisanu vrednost (npr. "8-10").
  const side = !!exercise.unilateral
  const reps: Column = { field: 'reps', label: t(side ? 'routine.colRepsPerSide' : 'routine.colReps'), placeholder: t('routine.phReps'), inputMode: 'text' }
  const duration: Column = { field: 'duration', label: t(side ? 'routine.colTimePerSide' : 'routine.colTime'), placeholder: '0:45', inputMode: 'text' }
  const weight = (label: string): Column => ({ field: 'weight', label, placeholder: t('routine.phKg'), inputMode: 'decimal' })
  switch (exercise.measurement) {
    case 'weight_reps':
      return [weight(exercise.load_mode === 'per_side' ? t('routine.colKgPerDumbbell') : t('routine.colKg')), reps]
    case 'weighted_bodyweight':
      return [weight(t('routine.colAddedKg')), reps]
    case 'assisted_bodyweight':
      return [weight(t('routine.colAssistKg')), reps]
    case 'bodyweight_reps':
      return [reps]
    case 'duration':
      return [duration]
    case 'distance_duration':
      return [
        { field: 'distance', label: t('routine.colKm'), placeholder: t('routine.phKm'), inputMode: 'decimal' },
        { ...duration, placeholder: '30:00' },
      ]
  }
}

function SetRow({
  label,
  isWarmup,
  set,
  columns,
  showRpe,
  onToggleType,
  onChange,
  onRemove,
}: {
  label: string
  isWarmup: boolean
  set: DraftSet
  columns: Column[]
  showRpe: boolean
  onToggleType: () => void
  onChange: (patch: Partial<DraftSet>) => void
  onRemove: () => void
}) {
  const { t } = useTranslation()
  return (
    <>
      <button
        type="button"
        onClick={onToggleType}
        aria-label={isWarmup ? t('routine.warmupAria') : t('routine.setAria', { n: label })}
        className={`min-h-11 rounded-lg text-sm font-bold ${isWarmup ? 'bg-accent/20 text-ink' : 'bg-surface text-ink'}`}
      >
        {label}
      </button>
      {columns.map((c) => (
        <input
          key={c.field}
          value={set[c.field]}
          onChange={(e) => onChange({ [c.field]: e.target.value })}
          placeholder={c.placeholder}
          inputMode={c.inputMode}
          aria-label={c.label}
          className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-surface px-2 text-center text-base outline-none focus:border-brand focus:bg-card"
        />
      ))}
      {showRpe && (
        // Warm-ups are not prescribed by intensity.
        <select
          value={isWarmup ? '' : set.rpe}
          disabled={isWarmup}
          onChange={(e) => onChange({ rpe: e.target.value })}
          aria-label={t('rpe.targetAria', { n: label })}
          className="min-h-11 w-full min-w-0 appearance-none rounded-lg border border-line bg-surface px-1 text-center text-base [text-align-last:center] outline-none focus:border-brand focus:bg-card disabled:opacity-40"
        >
          <option value="">–</option>
          {rpeChoices(parseRpe(set.rpe)).map((r) => (
            <option key={r} value={String(r)}>
              @{formatRpe(r)}
            </option>
          ))}
        </select>
      )}
      <IconButton label={t('routine.removeSet')} onClick={onRemove} path="M6 12h12" small />
    </>
  )
}

function IconButton({ label, path, onClick, disabled, small }: { label: string; path: string; onClick: () => void; disabled?: boolean; small?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className={`flex ${small ? 'min-h-11 w-10' : 'size-10'} shrink-0 items-center justify-center rounded-full text-muted active:bg-line disabled:opacity-30`}
    >
      <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d={path} />
      </svg>
    </button>
  )
}
