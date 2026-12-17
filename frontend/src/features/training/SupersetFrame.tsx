import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

/**
 * Frame around the exercises of one superset or tri-set. It says what that means in plain words
 * (one after another, rest after the round) and, during a workout, which round you are on.
 */
export function SupersetFrame({ labels, round, children }: {
  labels: string[]
  /** During a workout: the round in progress (1-based) and how many there are. */
  round?: { current: number; total: number }
  children: ReactNode
}) {
  const { t } = useTranslation()
  const letter = labels[0]?.charAt(0) ?? ''
  const title = t(labels.length > 2 ? 'routine.superset.triset' : 'routine.superset.title', { letter })
  const finished = round && round.current > round.total
  return (
    <section aria-label={title} className="flex flex-col gap-2 rounded-3xl border-2 border-brand/35 bg-brand-soft/40 p-2">
      <div className="flex items-start gap-3 px-2 pt-1">
        <p className="min-w-0 flex-1 text-sm">
          <span className="block font-bold text-brand-dark">{title}</span>
          <span className="block text-xs text-muted">{t('routine.superset.explain')}</span>
        </p>
        {round && round.total > 0 && (
          <span aria-live="polite" className="shrink-0 rounded-full bg-card px-2.5 py-1 text-xs font-semibold tabular-nums text-brand-dark ring-1 ring-brand/25">
            {finished ? t('routine.superset.roundsDone') : t('routine.superset.round', { current: round.current, total: round.total })}
          </span>
        )}
      </div>
      {children}
    </section>
  )
}

/** "A1" next to an exercise's name. */
export function SupersetBadge({ label }: { label: string | null }) {
  if (!label) return null
  return (
    <span className="mr-1.5 inline-flex min-w-7 items-center justify-center rounded-md bg-brand px-1.5 py-0.5 align-middle text-xs font-bold text-white">
      {label}
    </span>
  )
}
