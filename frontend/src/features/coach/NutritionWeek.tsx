import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, Card, FormError } from '../../components/ui'
import { formatDecimal } from '../../lib/format'
import { useClientWeek } from '../progress/weekApi'
import { shiftWeek, thisMonday, weekLabel } from '../progress/weeks'
import { redactWeek } from './access'
import { useClientGuard } from './guard'
import { NutritionDays } from './NutritionDays'

/** A client's food diary week by week: how much of it is known, and the averages of complete days. */
export function NutritionWeek({ clientId }: { clientId: string }) {
  const { t } = useTranslation()
  const current = thisMonday(new Date())
  const [monday, setMonday] = useState(current)
  const week = useClientWeek(clientId, monday)
  const guard = useClientGuard(clientId, week, { key: ['coach-client-week', clientId, monday], redact: redactWeek })
  // Nothing until read again under the current consents.
  const review = guard.state === 'ok' ? week.data : undefined
  const nutrition = review?.nutrition
  const kcal = nutrition?.avg_kcal ? Number(nutrition.avg_kcal) : null
  const target = nutrition?.avg_target_kcal ? Number(nutrition.avg_target_kcal) : null
  if (guard.state === 'revoked') return null
  return (
    <Card title={t('desk.nutrition.title')}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <Button size="sm" variant="ghost" onClick={() => setMonday(shiftWeek(monday, -1))} aria-label={t('week.previous')}>‹</Button>
        <p className="text-sm font-semibold">{weekLabel(monday)}</p>
        <Button size="sm" variant="ghost" disabled={monday >= current} onClick={() => setMonday(shiftWeek(monday, 1))} aria-label={t('week.next')}>›</Button>
      </div>
      {(week.isLoading || guard.state === 'stale') && <p className="text-muted">{t('common.loading')}</p>}
      {week.isError && !week.data && <FormError message={t('errors.loadFailed')} />}
      {review && !review.shared.nutrition && <p className="text-muted">{t('coach.notShared')}</p>}
      {nutrition && (
        <>
          {nutrition.days && <NutritionDays days={nutrition.days} />}
          {kcal !== null ? (
            <p className="mt-3 text-sm">
              {t('desk.nutrition.average', { value: formatDecimal(kcal) })}
              {target !== null && <span className="text-muted"> · {t('week.target', { value: formatDecimal(target) })} ({kcal > target ? '+' : ''}{formatDecimal(kcal - target)})</span>}
            </p>
          ) : <p className="mt-3 text-sm text-muted">{t('desk.nutrition.noComplete')}</p>}
        </>
      )}
    </Card>
  )
}
