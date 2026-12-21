import { useTranslation } from 'react-i18next'

import { selectClass } from '../../components/ui'
import type { MeasurementKind } from './api'

/**
 * Which measurement is shown: one compact list instead of a row of six chips that took two or
 * three lines on a phone.
 */
export function MeasurementKindSelect({ kinds, value, onChange, className = '' }: {
  kinds: MeasurementKind[]
  value: MeasurementKind
  onChange: (kind: MeasurementKind) => void
  className?: string
}) {
  const { t } = useTranslation()
  return (
    <select aria-label={t('progress.measurements')} value={value} onChange={(e) => onChange(e.target.value as MeasurementKind)}
      className={`${selectClass} !min-h-10 !w-auto !rounded-full !pl-4 !text-sm font-semibold ${className}`}>
      {kinds.map((k) => <option key={k} value={k}>{t(`progress.kind_${k}`)}</option>)}
    </select>
  )
}
