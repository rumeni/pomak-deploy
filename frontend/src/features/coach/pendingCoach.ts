import { useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

import { takePendingCoach } from './publicProfile'
import { takePendingInvite } from './workspace'

/**
 * After login or sign-up (and onboarding), someone who came from a shared coach profile is taken
 * back to it. Only the page opens: asking the coach is still their own choice.
 */
export function usePendingCoachRedirect(ready: boolean, canAcceptInvite = true) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  useEffect(() => {
    if (!ready) return
    // One effect owns both destinations: consuming a private invitation and dropping the
    // competing public profile must happen before any navigation is scheduled.
    const code = canAcceptInvite ? takePendingInvite() : null
    if (code || pathname.startsWith('/povezi/')) {
      takePendingCoach()
      if (code && !pathname.startsWith('/povezi/')) navigate(`/povezi/${code}`, { replace: true })
      return
    }
    const id = takePendingCoach()
    if (id && pathname !== `/treneri/${id}`) navigate(`/treneri/${id}?src=resume`, { replace: true })
  }, [ready, canAcceptInvite, navigate, pathname])
}
