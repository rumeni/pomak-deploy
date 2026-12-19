import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'

import type { Routine } from '../training/api'
import { getCurrentUserId } from '../../lib/currentUser'
import { setProgress, startEmpty, startFromRoutine } from './model'
import { loadPrevious } from './previous'
import { pendingSessions } from './outbox'
import { cancelRestEnd } from './restNotification'
import { getActiveWorkoutRow, startWorkoutIfUnchanged } from './store'
import { startConfirmedReplacement } from './startReplacement'

/**
 * Pokreće trening iz rutine ili prazan. Ako je drugi trening u toku, pita pre nego što ga
 * odbaci. Završeni treninzi su u redu za slanje, pa ih novi trening ne dira.
 */
export function useStartWorkout() {
  const { t } = useTranslation()
  const navigate = useNavigate()

  return async (routine: Routine | null, { planFirst = false } = {}) => {
    const current = await getActiveWorkoutRow()
    const ownerId = current?.ownerId ?? getCurrentUserId()
    if (!ownerId) return
    const slot = routine?.assigned_slot
    const personal = routine?.personal_slot
    if (slot || personal) {
      const pending = await pendingSessions(ownerId)
      if (pending.some((row) => !row.deleteRequested && !row.error &&
        (slot ? row.payload.plan_snapshot?.assigned_slot?.version_id === slot.version_id &&
          row.payload.plan_snapshot.assigned_slot.index === slot.index
          : personal && row.payload.routine_id === routine?.id &&
            (!row.payload.plan_snapshot?.personal_slot ||
              Object.keys(personal).every((key) => personal[key as keyof typeof personal] === row.payload.plan_snapshot?.personal_slot?.[key as keyof typeof personal])) ))) {
        window.alert(t('today.assignedSync'))
        return
      }
    }
    if (current) {
      // Say what is lost: the sets already done in the workout going on now.
      const done = setProgress(current.workout).done
      const question = done > 0
        ? t('workout.replaceConfirmSets', { name: current.workout.name, count: done })
        : t('workout.replaceConfirm', { name: current.workout.name })
      if (!window.confirm(question)) return
    }
    const now = new Date()
    const workout = routine
      ? startFromRoutine(routine, await loadPrevious(routine.exercises.map((e) => e.exercise.id)), now, planFirst)
      : startEmpty(t('workout.emptyName'), now)
    const started = await startConfirmedReplacement(
      () => startWorkoutIfUnchanged(workout, current?.workout.id ?? null, ownerId, current?.revision ?? 0),
      !!current,
      cancelRestEnd,
    )
    if (!started) {
      window.alert(t('workout.startConflict'))
      return
    }
    navigate('/trening/aktivan')
  }
}
