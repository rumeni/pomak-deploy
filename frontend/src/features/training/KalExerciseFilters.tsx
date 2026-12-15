import { useTranslation } from 'react-i18next'

import type { Muscle } from './api'
import { FOCUSES, JOINTS } from './focuses'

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
        {JOINTS.map((value) => <option key={value} value={value}>{t('kalExercises.' + value)}</option>)}
      </select>
    </div>
  )
}
