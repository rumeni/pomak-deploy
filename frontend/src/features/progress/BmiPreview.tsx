import { useTranslation } from 'react-i18next'

import { formatDecimal, toISODate } from '../../lib/format'
import { adultBmi } from './bmi'

/** Live numeric preview only; categories stay opt-in in the existing Progress panel. */
export function BmiPreview({ weightKg, heightCm, birthDate }: { weightKg: number | null; heightCm: number | null; birthDate: string }) {
  const { t } = useTranslation()
  if (weightKg === null || heightCm === null) return null
  const bmi = adultBmi(weightKg, heightCm, birthDate, toISODate(new Date()))
  if (!bmi) return null
  return (
    <div className="rounded-xl bg-surface p-3" aria-label={t('progress.bmiLabel')}>
      <p className="text-sm font-semibold tabular-nums">{t('progress.bmiLabel')}: {formatDecimal(bmi.value)}</p>
      <p className="mt-1 text-xs text-muted">{t('progress.bmiNote')}</p>
    </div>
  )
}
