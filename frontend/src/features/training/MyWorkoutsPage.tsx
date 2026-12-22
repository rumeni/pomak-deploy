import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { ActionFeedback } from '../../components/ActionFeedback'
import { Button, EmptyState, ScreenHeader } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { useBackTo } from '../../lib/backNavigation'
import { useLongPress } from '../../lib/useLongPress'
import { useAuth } from '../../lib/auth'
import { useMyPlan } from '../coach/plansApi'
import { useStartWorkout } from '../workout/useStartWorkout'
import { useMyProgram } from './myProgramApi'
import { asProgrammed } from './programStart'
import { useDeleteRoutine, useRestoreRoutine, useRoutines, type Routine } from './api'
import { MoreButton } from './MoreButton'
import { RoutineFeedback } from './RoutineFeedback'
import { WorkoutOptions } from './WorkoutOptions'

const HERE = '/trening/moji'

/** The athlete's own workouts: start, edit or make a new one. */
export function MyWorkoutsPage() {
  const { t } = useTranslation()
  const back = useBackTo('/trening')
  const { data: routines, isLoading, isError } = useRoutines()
  const start = useStartWorkout()
  const [starting, setStarting] = useState<string | null>(null)
  const [options, setOptions] = useState<Routine | null>(null)
  const [deleted, setDeleted] = useState<Routine | null>(null)
  const remove = useDeleteRoutine()
  const restore = useRestoreRoutine()
  const forget = useCallback(() => setDeleted(null), [])

  // A workout of the program in force starts with this week's numbers, as from Today.
  const { me } = useAuth()
  const plan = useMyPlan(!!me && !me.profile.is_coach, true)
  const program = useMyProgram()
  const onStart = async (routine: Routine) => {
    // Without the coach's plan (no internet) only the first week's numbers are known: say so.
    if (routine.from_coach && plan.data === undefined && !window.confirm(t('trainingHub.numbersUnknown'))) return
    setStarting(routine.id)
    try {
      const { routine: planned, planFirst } = asProgrammed(routine, plan.data, program.data)
      await start(planned, { planFirst })
    } finally {
      setStarting(null)
    }
  }

  return (
    <div className="min-h-full pb-10">
      <ScreenHeader
        title={t('trainingHub.workouts')}
        onBack={back}
        action={!!routines?.length && (
          <Link to="/trening/rutine/nova" state={{ from: HERE }} className="flex min-h-11 items-center rounded-xl px-3 font-semibold text-brand-dark active:bg-brand-soft">
            {t('training.new')}
          </Link>
        )}
      />
      <div className="mx-auto flex max-w-xl flex-col gap-3 p-4">
        <RoutineFeedback scope={HERE} />
        {isLoading && <p className="py-6 text-center text-muted">{t('common.loading')}</p>}
        {isError && <p className="py-6 text-center text-danger">{t('training.loadFailed')}</p>}
        {routines?.length === 0 && (
          <EmptyState
            title={t('training.firstRoutine')}
            text={t('training.firstRoutineText')}
            action={
              <Link to="/trening/rutine/nova" state={{ from: HERE }} className="inline-flex min-h-12 items-center rounded-xl bg-brand px-5 font-semibold text-white">
                {t('training.newRoutine')}
              </Link>
            }
          />
        )}
        {routines?.map((routine) => (
          <RoutineCard key={routine.id} routine={routine} starting={starting === routine.id || plan.isLoading || program.isLoading} onStart={() => void onStart(routine)} onHold={() => { remove.reset(); setOptions(routine) }} />
        ))}
        {!!routines?.length && <p className="hidden text-center text-sm text-muted [@media(pointer:coarse)]:block">{t('workoutOptions.holdHint')}</p>}
      </div>

      {options && (
        <WorkoutOptions
          title={options.name} editTo={`/trening/rutine/${options.id}`} from={HERE} removeLabel={t('routine.delete')}
          editLabel={options.from_coach ? t('routine.open') : undefined}
          busy={remove.isPending} error={remove.isError ? errorMessage(remove.error) : null} onClose={() => setOptions(null)}
          onRemove={() => remove.mutate(options.id, { onSuccess: () => { restore.reset(); setDeleted(options); setOptions(null) } })}
        />
      )}
      {deleted && (
        <ActionFeedback
          floating kind={restore.isError ? 'error' : 'info'} message={restore.isError ? errorMessage(restore.error) : t('workoutOptions.deleted')} detail={deleted.name}
          action={{ label: t('workoutOptions.undo'), disabled: restore.isPending, onClick: () => restore.mutate(deleted.id, { onSuccess: forget }) }}
          onDismiss={forget}
        />
      )}
    </div>
  )
}

function RoutineCard({ routine, starting, onStart, onHold }: { routine: Routine; starting: boolean; onStart: () => void; onHold: () => void }) {
  const { t } = useTranslation()
  const hold = useLongPress(onHold)
  const names = routine.exercises.map((e) => e.exercise.name)
  const sets = routine.exercises.reduce((sum, e) => sum + e.sets.filter((s) => s.set_type === 'working').length, 0)

  return (
    // The name keeps at least 11rem; on a narrow phone the buttons move under it instead of
    // squeezing the name into a column of single words.
    <article className="app-card flex flex-wrap items-center gap-1 !p-3">
      <Link to={`/trening/rutine/${routine.id}`} state={{ from: HERE }} draggable={false} {...hold} className="min-w-0 grow basis-44 rounded-xl p-2 active:bg-brand-soft">
        <h2 className="text-lg font-bold tracking-tight">{routine.name}</h2>
        <p className="text-sm text-muted">
          {routine.from_coach && <span className="font-semibold text-brand-dark">{t('routine.fromCoach')} · </span>}
          {t('training.exercises', { count: names.length })} · {t('training.workingSets', { count: sets })}
        </p>
        <p className="mt-1 line-clamp-2 text-sm">{names.join(', ')}</p>
      </Link>
      <div className="ml-auto flex shrink-0 items-center gap-1">
        <MoreButton name={routine.name} onClick={onHold} />
        <Button className="shrink-0 whitespace-nowrap px-4" onClick={onStart} disabled={starting}>
          {t('workout.start')}
        </Button>
      </div>
    </article>
  )
}
