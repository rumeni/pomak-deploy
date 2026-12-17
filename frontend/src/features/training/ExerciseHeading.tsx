import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import type { Exercise } from './api'
import { ExerciseThumb } from './ExerciseImage'
import { ExerciseInfoSheet } from './ExerciseInfoSheet'
import { SupersetBadge } from './SupersetFrame'

/** Sličica vežbe (dodir otvara crtež i podatke o vežbi) + naziv i opcioni red ispod; `superset` je oznaka "A1". */
export function ExerciseHeading({ exercise, superset, children, large = false }: { exercise: Exercise; superset?: string | null; children?: ReactNode; large?: boolean }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      {large ? (
        <button type="button" onClick={() => setOpen(true)} aria-label={t('exerciseInfo.open', { name: exercise.name })} className="relative shrink-0 rounded-3xl active:scale-[.98]">
          <ExerciseThumb exercise={exercise} size="lg" />
          <span aria-hidden className="absolute inset-x-1.5 bottom-1.5 rounded-full bg-[#10291d]/80 py-0.5 text-center text-[11px] font-semibold text-white backdrop-blur">{t('exerciseInfo.howTo')}</span>
        </button>
      ) : (
        <ExerciseThumbButton exercise={exercise} onClick={() => setOpen(true)} label={t('exerciseInfo.open', { name: exercise.name })} />
      )}
      <div className="min-w-0 flex-1">
        <h2 className={large ? 'font-display text-[22px] leading-tight' : 'font-semibold text-brand-dark'}><SupersetBadge label={superset ?? null} />{exercise.name}</h2>
        {children}
      </div>
      {open && <ExerciseInfoSheet exercise={exercise} onClose={() => setOpen(false)} />}
    </div>
  )
}

export function ExerciseThumbButton({ exercise, onClick, label }: { exercise: Exercise; onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} className="shrink-0 rounded-xl active:opacity-70">
      <ExerciseThumb exercise={exercise} />
    </button>
  )
}
