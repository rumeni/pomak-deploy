import { useTranslation } from 'react-i18next'

import { useAuth } from '../../lib/auth'
import { clearLocalData, unsentSummary } from '../workout/localData'

/**
 * Log out after asking about what only this device holds: workouts not sent yet belong to this
 * account, and after logging out nobody would see or send them.
 */
export function useLogout(): () => Promise<void> {
  const { me, logout } = useAuth()
  const { t } = useTranslation()
  return async () => {
    if (me) {
      const { active, pending } = await unsentSummary(me.id)
      if (pending > 0 && !window.confirm(t('profile.logoutUnsent', { count: pending }))) return
      if (active && !window.confirm(t('profile.logoutActive'))) return
      await clearLocalData(me.id)
    }
    logout()
  }
}
