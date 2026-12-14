import { useTranslation } from 'react-i18next'

import { ScreenHeader } from '../../components/ui'
import { useBackTo } from '../../lib/backNavigation'
import { HistoryList } from './HistoryList'

/** Trening → Istorija treninga: every finished workout, the latest first. */
export function HistoryPage() {
  const { t } = useTranslation()
  const back = useBackTo('/trening')
  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={t('trainingHub.history')} onBack={back} />
      <div className="mx-auto max-w-xl p-4"><HistoryList /></div>
    </div>
  )
}
