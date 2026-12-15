import { useEffect, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'

import { Button, Card } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { useCoachDashboard } from './api'
import { CoachHomePage } from './CoachHomePage'
import { CoachPage } from './CoachPage'
import { InviteAcceptPage } from './InviteAcceptPage'
import { isCoachId, savePendingCoach } from './publicProfile'
import { normalizeInviteCode, savePendingInvite } from './workspace'

/** /trener: the coach space's overview for a coach, the Coach tab for everyone else. */
export function CoachRoot() {
  const { me } = useAuth()
  return me?.profile.is_coach ? <CoachOnly><CoachHomePage /></CoachOnly> : <CoachPage />
}

/**
 * Coach-space screens. A coach who has not answered the starting questions is taken there first
 * (unless offline with nothing loaded: then the screens still open with what is cached).
 */
export function CoachOnly({ children }: { children: ReactNode }) {
  const { me } = useAuth()
  const isCoach = !!me?.profile.is_coach
  const dashboard = useCoachDashboard()
  if (!isCoach) return <Navigate to="/trener" replace />
  if (dashboard.data?.role === 'coach' && dashboard.data.profile_completed === false) return <Navigate to="/trener/pocetak" replace />
  return <>{children}</>
}

/** An invite link (/povezi/CODE) opened while logged in: a client confirms, a coach is told why not. */
export function InviteLinkPage() {
  const { t } = useTranslation()
  const { me } = useAuth()
  const navigate = useNavigate()
  if (me?.profile.is_coach) {
    return (
      <div className="p-4">
        <Card>
          <p>{t('coachSpace.connect.coachOpenedInvite')}</p>
          <Button className="mt-3" onClick={() => navigate('/trener', { replace: true })}>{t('coachSpace.tabs.overview')}</Button>
        </Card>
      </div>
    )
  }
  return <InviteAcceptPage />
}

/**
 * An invite link opened before logging in: keep the code (it survives sign-up, email
 * confirmation and onboarding), then sign up; whoever has an account switches to logging in.
 */
export function InviteLinkLoggedOut() {
  const { code } = useParams()
  const valid = normalizeInviteCode(code ?? '')
  useEffect(() => {
    if (valid) savePendingInvite(valid)
  }, [valid])
  return <Navigate to={valid ? '/registracija' : '/prijava'} replace />
}

/**
 * Signed in but not through email confirmation or onboarding yet: an invite link opened now is
 * kept and continues once the app is ready (usePendingInviteRedirect).
 */
export function RememberInviteLink() {
  const { pathname } = useLocation()
  const code = normalizeInviteCode(/^\/povezi\/([^/]+)/.exec(pathname)?.[1] ?? '')
  useEffect(() => {
    if (code) savePendingInvite(code)
  }, [code])
  return null
}

/** A shared short link (/t/<id>): in the app (and locally, without the web server) it is the profile. */
export function ShortCoachLink({ qr = false }: { qr?: boolean }) {
  const { id } = useParams()
  return <Navigate to={isCoachId(id) ? `/treneri/${id}?src=${qr ? 'qr' : 'link'}` : '/treneri'} replace />
}

/** Signed in but not ready yet (email, onboarding): a shared profile opened now waits until then. */
export function RememberCoachLink() {
  const { pathname } = useLocation()
  const id = /^\/(?:treneri|t)\/([^/]+)$/.exec(pathname)?.[1]
  useEffect(() => {
    if (isCoachId(id)) savePendingCoach(id)
  }, [id])
  return null
}
