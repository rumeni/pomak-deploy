import { Capacitor } from '@capacitor/core'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { appIntentLink } from './appLinks'
import { peekPendingInvite } from './workspace'

/**
 * On the login and sign-up screens: "a coach invited you, we continue right after". On an
 * Android phone's browser the invitation can also be opened in the installed app.
 */
export function PendingInviteBanner() {
  const { t } = useTranslation()
  const [code] = useState(() => peekPendingInvite())
  if (!code) return null
  const android = !Capacitor.isNativePlatform() && /Android/i.test(navigator.userAgent)
  return (
    <div role="status" className="mb-5 flex flex-col gap-2 rounded-2xl border border-accent/40 bg-accent/10 px-4 py-3 text-sm">
      <p className="font-semibold">{t('coachSpace.join.pendingTitle')}</p>
      <p className="text-muted">{t('coachSpace.join.pendingText')}</p>
      {android && (
        <a href={appIntentLink(code, window.location.origin)} className="font-semibold text-brand-dark underline">
          {t('coachSpace.join.openInApp')}
        </a>
      )}
    </div>
  )
}
