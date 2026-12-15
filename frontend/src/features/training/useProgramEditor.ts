import { useTranslation } from 'react-i18next'

import { errorMessage } from '../../lib/api'
import { athleteToday } from '../progress/streakModel'
import { useRoutines, type Routine } from './api'
import { newProgram, type MyProgram } from './myProgram'
import { useMyProgram, useSaveMyProgram } from './myProgramApi'
import { useSchedule } from './schedule'

/** What the week screens work on: the athlete's own program, or a coach's program for clients. */
export interface ProgramEditor {
  program: MyProgram | undefined
  routines: Routine[] | undefined
  today: string
  failed: boolean
  saving: boolean
  error: string | null
  save: (next: MyProgram, onSaved?: () => void) => void
  /** Address of the program; its weeks are under it. */
  base: string
  /** Title of the program's screen. */
  title: string
  /** Runs on calendar dates and can be trained. A coach's program gets its dates when it is assigned. */
  dated: boolean
}

/**
 * The program being edited. Every edit is saved at once; until the first one there is nothing on
 * the server and the screens show a new program with one week (the days of "Moj raspored").
 */
export function useProgramEditor(): ProgramEditor & { isNew: boolean } {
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
    base: '/trening/program',
    title: t('trainingHub.program'),
    dated: true,
    // A schedule that did not load must not look like an empty week 1: saving would replace it.
    failed: saved.isError || routines.isError || (none && schedule.isError && !schedule.data),
    saving: save.isPending,
    error: save.isError ? errorMessage(save.error) : null,
    save: (next, onSaved) => save.mutate(next, { onSuccess: onSaved }),
  }
}
