import { useTranslation } from 'react-i18next'

import type { Muscle } from './api'

export const FOCUSES: Partial<Record<Muscle, string[]>> = {
  chest: ['upper_chest', 'middle_chest', 'lower_chest'],
  back: ['back_width', 'back_thickness', 'lower_back'],
  shoulders: ['front_delts', 'side_delts', 'rear_delts'],
  legs: ['quads', 'hamstrings'],
  glutes: ['glutes'],
  biceps: ['biceps_long', 'biceps_short', 'biceps_both'],
  triceps: ['triceps_long', 'triceps_lateral_medial'],
  core: ['core'],
  full_body: ['full_body'],
}

export function KalExerciseFilters({ muscle, focus, joint, setFocus, setJoint }: {
  muscle: Muscle | ''
  focus: string
  joint: string
  setFocus: (value: string) => void
  setJoint: (value: string) => void
}) {
  const { t } = useTranslation()
  const options = muscle ? FOCUSES[muscle] ?? [] : []
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {options.length > 1 && (
        <select aria-label={t('kalExercises.focus')} value={focus} onChange={(e) => setFocus(e.target.value)} className="min-h-10 min-w-0 flex-1 rounded-xl border border-line bg-card px-2 text-sm">
          <option value="">{t('kalExercises.allFocuses')}</option>
          {options.map((value) => <option key={value} value={value}>{t('kalExercises.' + value)}</option>)}
        </select>
      )}
      <select aria-label={t('kalExercises.joint')} value={joint} onChange={(e) => setJoint(e.target.value)} className="min-h-10 min-w-0 flex-1 rounded-xl border border-line bg-card px-2 text-sm">
        <option value="">{t('kalExercises.allJoints')}</option>
        {['compound', 'isolation', 'other'].map((value) => <option key={value} value={value}>{t('kalExercises.' + value)}</option>)}
      </select>
    </div>
  )
}
