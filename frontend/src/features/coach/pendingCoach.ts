import { useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

import { takePendingCoach } from './publicProfile'
import { peekPendingInvite } from './workspace'

/**
 * After login or sign-up (and onboarding), someone who came from a shared coach profile is taken
 * back to it. Only the page opens: asking the coach is still their own choice.
 */
export function usePendingCoachRedirect(ready: boolean) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  useEffect(() => {
    if (!ready) return
    // A coach's private invitation goes first (usePendingInviteRedirect); the profile is dropped.
    if (peekPendingInvite() || pathname.startsWith('/povezi/')) { takePendingCoach(); return }
    const id = takePendingCoach()
    if (id && pathname !== `/treneri/${id}`) navigate(`/treneri/${id}`, { replace: true })
  }, [ready, navigate, pathname])
}
