import { App as CapApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { lazy, Suspense, useEffect, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'

import { usePendingCoachRedirect } from '../features/coach/pendingCoach'
import { appHome, isPersonalSpacePath } from '../features/coach/workspace'
import { RETURN_PATH } from '../features/auth/googleClient'
import { Button } from '../components/ui'
import { useAuth } from '../lib/auth'
import { isInstalledApp } from '../features/site/siteConfig'
import { canAccessAccountDeletion } from './verificationGate'

// Authentication and the private app are loaded on demand as well.
const InviteLinkLoggedOut = lazy(() => import('../features/coach/CoachRoutes').then((m) => ({ default: m.InviteLinkLoggedOut })))
const RememberCoachLink = lazy(() => import('../features/coach/CoachRoutes').then((m) => ({ default: m.RememberCoachLink })))
const RememberInviteLink = lazy(() => import('../features/coach/CoachRoutes').then((m) => ({ default: m.RememberInviteLink })))
const ShortCoachLink = lazy(() => import('../features/coach/CoachRoutes').then((m) => ({ default: m.ShortCoachLink })))
const PublicCoachPage = lazy(() => import('../features/coach/PublicCoachPage').then((m) => ({ default: m.PublicCoachPage })))
const LoginPage = lazy(() => import('../features/auth/LoginPage').then((m) => ({ default: m.LoginPage })))
const ForgotPasswordPage = lazy(() => import('../features/auth/AccountEmailPages').then((m) => ({ default: m.ForgotPasswordPage })))
const ResetPasswordPage = lazy(() => import('../features/auth/AccountEmailPages').then((m) => ({ default: m.ResetPasswordPage })))
const VerifyEmailPage = lazy(() => import('../features/auth/AccountEmailPages').then((m) => ({ default: m.VerifyEmailPage })))
const EmailVerificationPendingPage = lazy(() => import('../features/auth/AccountEmailPages').then((m) => ({ default: m.EmailVerificationPendingPage })))
const GoogleReturnPage = lazy(() => import('../features/auth/GoogleReturnPage').then((m) => ({ default: m.GoogleReturnPage })))
const DeleteAccountPage = lazy(() => import('../features/auth/DeleteAccountPage').then((m) => ({ default: m.DeleteAccountPage })))
const RegisterPage = lazy(() => import('../features/auth/RegisterPage').then((m) => ({ default: m.RegisterPage })))
const OnboardingPage = lazy(() => import('../features/onboarding/OnboardingPage').then((m) => ({ default: m.OnboardingPage })))
const SignedInRoutes = lazy(() => import('./SignedInRoutes').then((m) => ({ default: m.SignedInRoutes })))
const SessionServices = lazy(() => import('./SessionServices').then((m) => ({ default: m.SessionServices })))

// The public site loads on demand, so signed-in users and the installed app do not download it
// at start. Its chunks are still precached by the service worker, so it opens offline too.
const LandingPage = lazy(() => import('../features/site/LandingPage').then((m) => ({ default: m.LandingPage })))
const AthletesPage = lazy(() => import('../features/site/AthletesPage').then((m) => ({ default: m.AthletesPage })))
const CoachesSitePage = lazy(() => import('../features/site/CoachesSitePage').then((m) => ({ default: m.CoachesSitePage })))
const DownloadPage = lazy(() => import('../features/site/DownloadPage').then((m) => ({ default: m.DownloadPage })))
const FaqPage = lazy(() => import('../features/site/FaqPage').then((m) => ({ default: m.FaqPage })))

/** A site page, with the site's dark backdrop while its code loads. */
function Site({ children }: { children: ReactNode }) {
  return <Suspense fallback={<div className="min-h-dvh bg-[#0a1a12]" />}>{children}</Suspense>
}

function Screen({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  return <Suspense fallback={<div className="flex h-full items-center justify-center text-muted">{t('common.loading')}</div>}>{children}</Suspense>
}

export function App() {
  const { me, loading, unreachable } = useAuth()
  // Anonymous browser visitors have no account data to synchronize and no workout
  // notifications. Android must still reconcile/clear a stale notification at logout.
  // Keep the services outside route suspense boundaries so navigation never resets them.
  return (
    <>
      {(me || Capacitor.isNativePlatform()) && (
        <Suspense fallback={null}>
          <SessionServices ownerId={me?.id} authPending={loading || unreachable} />
        </Suspense>
      )}
      <AppRoutes />
    </>
  )
}

function AppRoutes() {
  const { me, loading, unreachable, retry } = useAuth()
  const location = useLocation()
  const { t } = useTranslation()
  // Choose exactly one post-login destination, prioritizing a client's private invitation.
  const readyForRedirect = !!me && !loading && !unreachable && (!!me.profile.onboarding_completed_at || me.profile.is_coach)
    && (!me.email_verification_required || !!me.email_verified)
    && !['/lozinka/reset', '/potvrda-emaila'].includes(location.pathname)
    && !canAccessAccountDeletion(location.pathname, !!me)
  usePendingCoachRedirect(readyForRedirect, !!me && !me.profile.is_coach)

  if (loading) {
    return <div className="flex h-full items-center justify-center text-muted">{t('common.loading')}</div>
  }

  if (unreachable) return <UnreachableScreen onRetry={retry} />

  // Recovery links must work even when the browser still has an old session
  // or is paused in onboarding.
  if (location.pathname === '/lozinka/reset') return <Screen><ResetPasswordPage /></Screen>
  if (location.pathname === '/potvrda-emaila') return <Screen><VerifyEmailPage /></Screen>
  // Google's answer on the web, signed in or not (a sign-in, or a confirmation for a signed-in page).
  if (location.pathname === RETURN_PATH) return <Screen><GoogleReturnPage /></Screen>

  // Unverified accounts must be able to delete their data before onboarding.
  if (canAccessAccountDeletion(location.pathname, !!me)) return <Screen><DeleteAccountPage /></Screen>

  if (!me) {
    return (
      <Screen><Routes>
        {/* The public site; the installed app (Android, home screen) opens straight on login. */}
        <Route path="/" element={isInstalledApp() ? <Navigate to="/prijava" replace /> : <Site><LandingPage /></Site>} />
        <Route path="/o-pomaku" element={<Navigate to="/" replace />} />
        <Route path="/za-vezbace" element={<Site><AthletesPage /></Site>} />
        <Route path="/za-trenere" element={<Site><CoachesSitePage /></Site>} />
        <Route path="/preuzmi" element={<Site><DownloadPage /></Site>} />
        <Route path="/pitanja" element={<Site><FaqPage /></Site>} />
        <Route path="/prijava" element={<LoginPage />} />
        <Route path="/registracija" element={<RegisterPage />} />
        <Route path="/lozinka/zaboravljena" element={<ForgotPasswordPage />} />
        <Route path="/povezi/:code" element={<InviteLinkLoggedOut />} />
        {/* A coach's public profile from a shared link: readable without an account. */}
        <Route path="/treneri/:id" element={<PublicCoachPage />} />
        <Route path="/t/:id" element={<ShortCoachLink />} />
        <Route path="/t/:id/qr" element={<ShortCoachLink qr />} />
        <Route path="*" element={<Navigate to="/prijava" replace />} />
      </Routes></Screen>
    )
  }

  if (me.email_verification_required && !me.email_verified) {
    return <Screen>
      <RememberInviteLink />
      <RememberCoachLink />
      <Routes>
        <Route path="*" element={<EmailVerificationPendingPage />} />
      </Routes>
    </Screen>
  }

  // A coach starts in the coach space; their own training, food and body questions wait until they
  // open the personal space.
  if (!me.profile.onboarding_completed_at && (!me.profile.is_coach || isPersonalSpacePath(location.pathname))) {
    return <Screen><RememberInviteLink /><RememberCoachLink /><OnboardingPage /></Screen>
  }

  return (
    <Routes>
      {/* In a browser `/` is the public site for everyone signed in, and its header offers to open
          the app; the installed app (Android, home screen) opens straight on the user's own space.
          Sessions that still have to verify their email or finish onboarding never get here: those
          gates above answer every address, `/` included. */}
      <Route path="/" element={isInstalledApp() ? <Navigate to={appHome(me)} replace /> : <Site><LandingPage /></Site>} />
      <Route path="/o-pomaku" element={<Navigate to="/" replace />} />
      <Route path="/za-vezbace" element={<Site><AthletesPage /></Site>} />
      <Route path="/za-trenere" element={<Site><CoachesSitePage /></Site>} />
      <Route path="/preuzmi" element={<Site><DownloadPage /></Site>} />
      <Route path="/pitanja" element={<Site><FaqPage /></Site>} />
      <Route path="*" element={<Screen><SignedInRoutes me={me} /></Screen>} />
    </Routes>
  )
}

/** Korisnik je prijavljen, ali server nije dostupan: ne prikazuj ekran za prijavu. */
function UnreachableScreen({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation()
  useEffect(() => {
    // Pokušaj ponovo kad se aplikacija vrati iz pozadine ili kad pregledač javi da ima mreže.
    window.addEventListener('online', onRetry)
    const resume = Capacitor.isNativePlatform() ? CapApp.addListener('resume', onRetry) : null
    return () => {
      window.removeEventListener('online', onRetry)
      void resume?.then((h) => h.remove())
    }
  }, [onRetry])

  return (
    <main className="pt-safe pb-safe mx-auto flex min-h-full max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="text-4xl font-extrabold tracking-tight text-brand">POMAK</p>
      <p className="text-muted">{t('errors.noConnection')}</p>
      <Button onClick={onRetry}>{t('common.retry')}</Button>
    </main>
  )
}
