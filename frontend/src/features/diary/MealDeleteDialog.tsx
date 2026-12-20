import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { BottomSheet } from '../../components/BottomSheet'
import { Button, FormError } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { formatShortDate } from '../../lib/format'
import { totals } from './model'
import { deleteMealEntries } from './store'
import type { DiaryEntry, MealKey } from './types'

export type MealDeletion = { meal: MealKey; label: string; entries: DiaryEntry[] }

/** The hold/more action opens a confirmation, not an immediate deletion. */
export function MealDeleteDialog({ ownerId, date, selection, onClose, onNotice }: {
  ownerId: string
  date: string
  selection: MealDeletion
  onClose: () => void
  onNotice: (message: string, kind?: 'queued' | 'info') => void
}) {
  const { t } = useTranslation()
  const busy = useRef(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const remove = async () => {
    if (busy.current) return
    busy.current = true
    setPending(true)
    setError(null)
    try {
      const count = await deleteMealEntries(ownerId, date, selection.meal, selection.entries.map((entry) => entry.id))
      onNotice(t(count ? 'diary.entireMealRemoved' : 'diary.nothingToRemove'), count ? 'queued' : 'info')
      onClose()
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  return (
    <BottomSheet label={selection.label} title={selection.label} kicker={t('diary.removeEntireMeal')} onClose={() => { if (!busy.current) onClose() }}>
      <p className="mt-3 text-sm text-muted">{t('diary.removeEntireMealConfirm', { date: formatShortDate(date), count: selection.entries.length, kcal: totals(selection.entries).kcal })}</p>
      <div className="mt-4 flex flex-col gap-2">
        <FormError message={error} />
        <Button variant="danger" disabled={pending} onClick={() => void remove()}>{t('diary.removeEntireMeal')}</Button>
        <Button variant="secondary" disabled={pending} onClick={onClose}>{t('common.close')}</Button>
      </div>
    </BottomSheet>
  )
}
