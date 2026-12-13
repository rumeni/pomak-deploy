import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'

import { Button, EmptyState, ScreenHeader } from '../../components/ui'
import { useStartWorkout } from '../workout/useStartWorkout'
import { useRoutines, type Routine } from './api'
import { RoutineFeedback } from './RoutineFeedback'

const HERE = '/trening/moji'

/** The athlete's own workouts: start, edit or make a new one. */
export function MyWorkoutsPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { data: routines, isLoading, isError } = useRoutines()
  const start = useStartWorkout()
  const [starting, setStarting] = useState<string | null>(null)

  const onStart = async (routine: Routine) => {
    setStarting(routine.id)
    try {
      await start(routine)
    } finally {
      setStarting(null)
    }
  }

  return (
    <div className="min-h-full pb-10">
      <ScreenHeader
        title={t('trainingHub.workouts')}
        onBack={() => navigate('/trening', { replace: true })}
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
          <RoutineCard key={routine.id} routine={routine} starting={starting === routine.id} onStart={() => void onStart(routine)} />
        ))}
      </div>
    </div>
  )
}

function RoutineCard({ routine, starting, onStart }: { routine: Routine; starting: boolean; onStart: () => void }) {
  const { t } = useTranslation()
  const names = routine.exercises.map((e) => e.exercise.name)
  const sets = routine.exercises.reduce((sum, e) => sum + e.sets.filter((s) => s.set_type === 'working').length, 0)

  return (
    <article className="app-card flex items-center gap-3 !p-3">
      <Link to={`/trening/rutine/${routine.id}`} state={{ from: HERE }} className="min-w-0 flex-1 rounded-xl p-2 active:bg-brand-soft">
        <h2 className="text-lg font-bold tracking-tight">{routine.name}</h2>
        <p className="text-sm text-muted">
          {t('training.exercises', { count: names.length })} · {t('training.workingSets', { count: sets })}
        </p>
        <p className="mt-1 line-clamp-2 text-sm">{names.join(', ')}</p>
      </Link>
      <Button className="shrink-0 px-4" onClick={onStart} disabled={starting}>
        {t('workout.start')}
      </Button>
    </article>
  )
}
