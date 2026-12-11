import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui'
import { useNow } from '../../lib/useNow'
import { formatDuration } from '../training/labels'
import { elapsedMs, MAX_TIMER_SECONDS, pauseClock, resumeClock, type ExerciseClock } from './exerciseTimer'
import { restEndedFeedback } from './restNotification'

/** One active exercise timer on the workout screen. No automatic set confirmation. */
export function ExerciseSetTimer({ target, startedAt, label, unilateral, disabled, onApply, onCancel }: {
  target: number | null
  startedAt: number
  label: string
  unilateral: boolean
  disabled: boolean
  onApply: (seconds: number) => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const [clock, setClock] = useState<ExerciseClock>(() => ({ accumulatedMs: 0, runningSince: startedAt }))
  const now = useNow(clock.runningSince !== null)
  const limit = target ?? MAX_TIMER_SECONDS
  const elapsed = elapsedMs(clock, Math.max(now.getTime(), startedAt), limit)
  const finished = elapsed >= limit * 1000
  const running = clock.runningSince !== null && !finished
  const seconds = Math.floor(elapsed / 1000)
  const display = target === null ? seconds : Math.ceil((target * 1000 - elapsed) / 1000)
  const notified = useRef(false)
  useEffect(() => {
    if (finished && !notified.current && !disabled) {
      notified.current = true
      if (target !== null && document.visibilityState === 'visible') void restEndedFeedback().catch(() => undefined)
    }
  }, [finished, target, disabled])
  const apply = () => {
    const measured = Math.floor(elapsedMs(clock, Date.now(), limit) / 1000)
    if (!disabled && measured >= 1) onApply(measured)
  }
  return (
    <div className="mt-3 flex flex-col gap-2 rounded-xl bg-surface p-3 ring-1 ring-line">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold">{t('workout.exerciseTimer.set', { n: label })}</p>
        <button type="button" onClick={onCancel} className="min-h-11 px-2 text-sm text-muted">{t('workout.exerciseTimer.cancel')}</button>
      </div>
      <div className="flex flex-col items-center gap-1">
        <p className="text-4xl font-bold tabular-nums" role="timer" aria-live="off">{formatDuration(display)}</p>
        {finished && <p role="status" className="text-sm font-semibold text-brand-dark">{t('workout.exerciseTimer.finished')}</p>}
        {!finished && target !== null && <p className="text-xs text-muted">{t('workout.exerciseTimer.target', { time: formatDuration(target) })}</p>}
      </div>
      {unilateral && <p className="text-xs text-muted">{t('workout.exerciseTimer.perSide')}</p>}
      <div className="flex flex-wrap gap-2">
        {!finished && <Button type="button" variant="secondary" className="flex-1" disabled={disabled} onClick={() => setClock((c) => running ? pauseClock(c, Date.now(), limit) : resumeClock(c, Date.now()))}>{t(running ? 'workout.exerciseTimer.pause' : 'workout.exerciseTimer.resume')}</Button>}
        <Button type="button" className="flex-1" disabled={disabled || seconds < 1} onClick={apply}>{t('workout.exerciseTimer.useTime')}</Button>
      </div>
      <p className="text-xs text-muted">{t('workout.exerciseTimer.confirmHint')}</p>
    </div>
  )
}
