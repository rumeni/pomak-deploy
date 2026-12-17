import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { inviteClientPath } from './workspace'

/** Where a coach screen needs a client and there is none yet: why, and the way to invite one. */
export function NoClientsYet({ text, returnTo }: { text: string; returnTo?: string }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted">{text}</p>
      <Link to={inviteClientPath(returnTo)} className="app-button app-button-primary flex min-h-12 items-center justify-center bg-brand px-5 font-semibold text-white active:bg-brand-dark">
        {t('coachSpace.inviteClient')}
      </Link>
    </div>
  )
}
