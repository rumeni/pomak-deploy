import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'

import { ScreenHeader } from '../../components/ui'
import { HistoryList } from './HistoryList'

/** Trening → Istorija treninga: every finished workout, the latest first. */
export function HistoryPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={t('trainingHub.history')} onBack={() => navigate('/trening', { replace: true })} />
      <div className="mx-auto max-w-xl p-4"><HistoryList /></div>
    </div>
  )
}
