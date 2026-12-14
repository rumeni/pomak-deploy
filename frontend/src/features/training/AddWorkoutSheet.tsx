import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { BottomSheet } from '../../components/BottomSheet'
import { FormError } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import type { Routine } from './api'
import type { Program } from './programs'
import { useAddSuggested, useOwnCopies, usePrograms, useSuggestedWorkouts } from './usePrograms'

const row = 'flex min-h-14 w-full flex-col justify-center rounded-xl bg-card px-3 py-2 text-left ring-1 ring-line active:bg-brand-soft disabled:opacity-50'

/** What to train on a day: one's own workouts, the suggested ones, and at the end a new one. */
export function AddWorkoutSheet({ day, routines, except, returnTo, saving, error, onPick, onClose }: {
  /** "Nedelja 2 · Ponedeljak" */
  day: string
  routines: Routine[]
  /** The workout being replaced: not offered. */
  except?: string
  /** Where the editor returns with the new workout. */
  returnTo: string
  saving: boolean
  error: string | null
  onPick: (routineId: string) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const programs = usePrograms()
  const standalone = useSuggestedWorkouts()
  const add = useAddSuggested()
  const catalog = [...(standalone.data ?? []), ...(programs.data ?? [])]
  const ownCopy = useOwnCopies(routines, catalog)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)
  const shown = [...(standalone.data ?? []), ...(showAll ? programs.data ?? [] : [])]
  // A suggestion added before is already in the first list.
  const suggestions = shown.flatMap((program) => program.routines.map((routine, index) => ({ program, routine, index })))
    .filter(({ program, index }) => !ownCopy(program, index))
  const own = routines.filter((r) => r.id !== except)
  const disabled = busy || saving

  const pickSuggested = async (program: Program, index: number) => {
    setBusy(true)
    setFailed(null)
    try {
      onPick((await add(program, index)).id)
    } catch (e) {
      setFailed(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <BottomSheet label={t('myProgram.addWorkout')} kicker={day} title={t('myProgram.addWorkout')} onClose={onClose}>
      <div className="mt-3 flex flex-col gap-2 pb-2">
        <FormError message={failed ?? error} />
        {own.length > 0 && <h3 className="text-sm font-semibold text-muted">{t('training.myRoutines')}</h3>}
        {own.map((r) => (
          <button key={r.id} type="button" className={row} disabled={disabled} onClick={() => onPick(r.id)}>
            <span className="font-semibold">{r.name}</span>
            <span className="text-sm text-muted">{t('training.exercises', { count: r.exercises.length })}</span>
          </button>
        ))}
        {suggestions.length > 0 && <h3 className="mt-2 text-sm font-semibold text-muted">{t('myProgram.suggested')}</h3>}
        {suggestions.map(({ program, routine, index }) => (
          <button key={`${program.key}-${index}`} type="button" className={row} disabled={disabled} onClick={() => void pickSuggested(program, index)}>
            <span className="font-semibold">{routine.name}</span>
            <span className="text-sm text-muted">{program.name} · {t('training.exercises', { count: routine.exercises.length })}</span>
          </button>
        ))}
        {standalone.isLoading && <p className="text-sm text-muted">{t('common.loading')}</p>}
        {standalone.isError && <p className="text-sm text-danger">{t('training.loadFailed')}</p>}
        {!showAll && (
          <button type="button" onClick={() => setShowAll(true)} className="min-h-11 rounded-xl text-sm font-semibold text-brand-dark active:bg-brand-soft">{t('trainingHub.showProgramWorkouts')}</button>
        )}
        <Link to="/trening/rutine/nova" state={{ from: returnTo }} className="app-button mt-2 flex min-h-12 items-center justify-center bg-brand font-semibold text-white">+ {t('myProgram.createWorkout')}</Link>
      </div>
    </BottomSheet>
  )
}
