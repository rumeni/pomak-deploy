import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import type { RoutineExercise } from './api'
import { ExerciseThumb } from './ExerciseImage'
import { describeSets } from './myProgram'

/** The exercises of a workout with their sets, reps and weights; `before` marks what a program week changed. */
export function WorkoutSummary({ exercises, before, action }: {
  exercises: RoutineExercise[]
  before?: RoutineExercise[]
  action?: (item: RoutineExercise) => ReactNode
}) {
  const { t } = useTranslation()
  const units = { kg: t('myProgram.unitKg') }
  return (
    <ul className="flex flex-col divide-y divide-line">
      {exercises.map((item, i) => {
        const now = describeSets(item, units)
        const was = before?.[i] ? describeSets(before[i], units) : now
        return (
          <li key={`${item.exercise.id}-${i}`} className="flex items-center gap-3 py-2.5">
            <ExerciseThumb exercise={item.exercise} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="break-words font-semibold leading-snug">{item.exercise.name}</p>
              <p className={`text-sm tabular-nums ${now === was ? 'text-muted' : 'font-semibold text-brand-dark'}`}>{now || item.notes}</p>
              {now !== was && <p className="text-xs tabular-nums text-muted">{t('myProgram.was', { plan: was })}</p>}
              {now && item.notes && <p className="whitespace-pre-line break-words text-xs text-muted">{item.notes}</p>}
            </div>
            {action?.(item)}
          </li>
        )
      })}
    </ul>
  )
}
