import { useTranslation } from 'react-i18next'

import { errorMessage } from '../../lib/api'
import { athleteToday } from '../progress/streakModel'
import { useRoutines } from './api'
import { newProgram, type MyProgram } from './myProgram'
import { useMyProgram, useSaveMyProgram } from './myProgramApi'
import { useSchedule } from './schedule'

/**
 * The program being edited. Every edit is saved at once; until the first one there is nothing on
 * the server and the screens show a new program with one week (the days of "Moj raspored").
 */
export function useProgramEditor() {
  const { t } = useTranslation()
  const saved = useMyProgram()
  const routines = useRoutines()
  const none = saved.data === null
  const schedule = useSchedule(none)
  const save = useSaveMyProgram()
  const today = athleteToday()
  const program: MyProgram | undefined = saved.data
    ?? (none && schedule.data
      ? newProgram(t('myProgram.defaultName'), today, schedule.data.days.map(({ weekday, routine_id }) => ({ weekday, routine_id })))
      : undefined)
  return {
    program,
    isNew: none,
    routines: routines.data,
    today,
    // A schedule that did not load must not look like an empty week 1: saving would replace it.
    failed: saved.isError || routines.isError || (none && schedule.isError && !schedule.data),
    saving: save.isPending,
    error: save.isError ? errorMessage(save.error) : null,
    save: (next: MyProgram, onSaved?: () => void) => save.mutate(next, { onSuccess: onSaved }),
  }
}
