import { useTranslation } from 'react-i18next'

import { ScreenHeader } from '../../components/ui'
import { useBackTo } from '../../lib/backNavigation'
import { ChangeList } from './ChangeList'

/** Who changed what in the shared library. Values are put back on the item's own screen. */
export function StudioHistoryPage() {
  const { t } = useTranslation()
  const back = useBackTo('/studio')
  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={t('studio.history')} onBack={back} />
      <div className="mx-auto flex max-w-xl flex-col gap-3 p-4">
        <ChangeList />
      </div>
    </div>
  )
}
