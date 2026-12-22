import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { BottomSheet } from '../../components/BottomSheet'
import { Button, FormError } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import type { DisplayDay } from './model'
import { setDayStatus } from './store'
import type { DayStatus } from './types'

/** Whether everything eaten is written down; only complete days count in averages. */
export function DayStatusLine({ date, day, ownerId, onNotice }: { date: string; day: DisplayDay; ownerId: string | undefined; onNotice: (message: string) => void }) {
  const { t } = useTranslation()
  // Dan bez unosa i bez oznake se jasno razlikuje od dana "u toku".
  const status: DayStatus | 'none' = day.status ?? (day.entries.length ? 'in_progress' : 'none')
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const set = (s: DayStatus) => {
    if (!ownerId) return
    setError(null)
    void setDayStatus(ownerId, date, s).then(() => { setOpen(false); onNotice(t('feedback.dayUpdated')) }).catch((cause) => setError(errorMessage(cause)))
  }

  return (
    <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-2">
      <span className="text-sm text-muted">{t('diary.statusTitle')}: <span className="font-semibold text-ink">{t(`diary.status_${status}`)}</span></span>
      {/* A day without entries has nothing to be complete: it would only stand for zero calories. */}
      {status !== 'none' && <button type="button" onClick={() => setOpen(true)} className="min-h-11 rounded-xl px-2 text-sm font-semibold text-brand-dark active:bg-brand-soft">{t('nutritionHub.changeStatus')}</button>}
      {open && (
        <BottomSheet label={t('diary.statusTitle')} title={t('diary.statusTitle')} onClose={() => setOpen(false)}>
          <p className="mt-2 text-sm text-muted">{t(status === 'complete' ? 'diary.completeDone' : 'diary.completeHint')}</p>
          <div className="mt-3 flex flex-col gap-2 pb-2">
            <FormError message={error} />
            {status !== 'complete' && day.entries.length > 0 && <Button onClick={() => set('complete')}>{t('diary.markComplete')}</Button>}
            {status === 'in_progress' && <Button variant="secondary" onClick={() => set('incomplete')}>{t('diary.markIncomplete')}</Button>}
            {(status === 'complete' || status === 'incomplete') && <Button variant="ghost" onClick={() => set('in_progress')}>{t('diary.markInProgress')}</Button>}
          </div>
        </BottomSheet>
      )}
    </div>
  )
}
