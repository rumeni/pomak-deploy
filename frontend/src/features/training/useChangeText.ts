import { useTranslation } from 'react-i18next'

import type { Routine } from './api'
import { describeAmounts, type ProgramChange } from './myProgram'

/** "Potisak sa ravne klupe: +2 pon. · +2,5 kg (svake nedelje)" */
export function useChangeText(routines: Routine[] | undefined) {
  const { t } = useTranslation()
  const units = { reps: t('myProgram.unitReps'), sets: t('myProgram.unitSets'), kg: t('myProgram.unitKg'), seconds: t('myProgram.unitSeconds'), rpe: 'RPE' }
  return (change: ProgramChange): string => {
    const exercise = routines?.flatMap((r) => r.exercises).find((e) => e.exercise.id === change.exercise_id)?.exercise.name
    const name = change.exercise_id === null ? t('myProgram.change.all') : exercise ?? t('myProgram.change.unknownExercise')
    const scope = change.scope === 'onward' ? '' : ` (${t(`myProgram.scopeShort.${change.scope}`)})`
    // Only in one workout (and one appearance in it): which.
    const routine = change.routine_id ? routines?.find((r) => r.id === change.routine_id)?.name : undefined
    const where = routine ? ` · ${t(change.occurrence ? 'myProgram.change.onlyInAt' : 'myProgram.change.onlyIn', { name: routine, occurrence: change.occurrence })}` : ''
    return `${name}: ${describeAmounts(change, units)}${scope}${where}`
  }
}
