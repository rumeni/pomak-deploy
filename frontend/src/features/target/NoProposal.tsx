import { useTranslation } from 'react-i18next'

import { Button, Card } from '../../components/ui'
import type { UnsupportedReason } from './api'

/** Why there is no automatic proposal. Below the calorie floor it only warns: no shortcut to an own target. */
export function NoProposal({ reason, floor, onManual }: { reason: UnsupportedReason; floor?: number; onManual: () => void }) {
  const { t } = useTranslation()
  return (
    <Card>
      <h2 className="font-semibold">{t('target.unsupportedTitle')}</h2>
      <p className="mt-1 text-sm">{t(`target.unsupported_${reason}`, { floor })}</p>
      {reason !== 'below_floor' && (
        <div className="mt-4">
          <Button variant="ghost" onClick={onManual}>{t('target.enterOwn')}</Button>
        </div>
      )}
    </Card>
  )
}
