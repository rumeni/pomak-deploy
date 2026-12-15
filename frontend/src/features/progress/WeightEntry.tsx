import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { BottomSheet } from '../../components/BottomSheet'
import { Button } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { formatDecimal, formatShortDate, parseDecimal, toISODate } from '../../lib/format'
import { uuid } from '../../lib/uuid'
import { useAddMeasurement, useMeasurements } from './api'

/** Today's body weight in a small panel from the bottom; closes once it is saved. */
export function WeightSheet({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const { data } = useMeasurements('weight')
  const add = useAddMeasurement()
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  // The same ID when trying again: the server does not write the measurement twice.
  const id = useRef(uuid())
  const latest = data?.[0]
  const today = toISODate(new Date())

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    const n = parseDecimal(value)
    if (n === null) return setError(t('progress.invalidValue'))
    add.mutate({ id: id.current, kind: 'weight', value: String(n), measured_on: today }, { onSuccess: onClose })
  }

  return (
    <BottomSheet label={t('today.weightToday')} title={t('today.weightToday')} onClose={onClose} initialFocus={(root) => root.querySelector('input')}>
      {latest && (
        <p className="text-sm text-muted tabular-nums">
          {t('today.lastWeight', {
            value: formatDecimal(Number(latest.value)),
            date: latest.measured_on === today ? t('diary.today').toLowerCase() : formatShortDate(latest.measured_on),
          })}
        </p>
      )}
      <form onSubmit={onSubmit} noValidate className="mt-3 flex gap-2">
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          inputMode="decimal"
          placeholder={t('today.weightPlaceholder')}
          aria-label={t('today.weightToday')}
          className="min-h-12 min-w-0 flex-1 rounded-xl border border-line bg-card px-4 text-base tabular-nums outline-none focus:border-brand"
        />
        <Button type="submit" disabled={add.isPending} className="shrink-0">{t('today.saveWeight')}</Button>
      </form>
      {(error || add.isError) && <p role="alert" className="mt-2 text-sm text-danger">{error ?? errorMessage(add.error)}</p>}
    </BottomSheet>
  )
}
