import { App as CapApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { lazy, Suspense, useEffect, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'

import { CoachClientsPage } from '../features/coach/CoachClientsPage'
import { ArchivePage, CoachInboxPage } from '../features/coach/CoachInboxPage'
import { CoachProfilePage } from '../features/coach/CoachProfilePage'
import { CoachServicesPage, ServiceEditorPage } from '../features/coach/CoachServicesPage'
import { FavoritesPage } from '../features/coach/FavoritesPage'
import { CoachProgramsPage } from '../features/coach/CoachProgramsPage'
import { AssignTemplatePage } from '../features/coach/AssignTemplatePage'
import { PlanEditorPage } from '../features/coach/PlanEditorPage'
import { TemplateEditorPage } from '../features/coach/TemplateEditorPage'
import { TemplateWeekPage } from '../features/coach/TemplateWeekPages'
import { WorkoutReviewPage } from '../features/coach/WorkoutReviewPage'
import { ClientNutritionPlanPage } from '../features/coach/ClientNutritionPlanPage'
import { ClientWeekPage } from '../features/coach/ClientWeekPage'
import { WeekPage } from '../features/progress/WeekPage'
import { BookSessionPage } from '../features/schedule/BookSessionPage'
import { CoachCalendarPage } from '../features/schedule/CoachCalendarPage'
import { ScheduleSettingsPage } from '../features/schedule/ScheduleSettingsPage'
import { CoachOnly, CoachRoot, InviteLinkLoggedOut, InviteLinkPage, RememberCoachLink, RememberInviteLink, ShortCoachLink } from '../features/coach/CoachRoutes'
import { ComparePage } from '../features/coach/ComparePage'
import { usePendingCoachRedirect } from '../features/coach/pendingCoach'
import { PublicCoachPage } from '../features/coach/PublicCoachPage'
import { CoachPublicPage, FindCoachPage } from '../features/coach/FindCoach'
import { appHome, isPersonalSpacePath } from '../features/coach/workspace'
import { LoginPage } from '../features/auth/LoginPage'
import { ForgotPasswordPage, ResetPasswordPage, VerifyEmailPage, EmailVerificationPendingPage } from '../features/auth/AccountEmailPages'
import { ChangePasswordPage } from '../features/auth/ChangePasswordPage'
import { LinkGooglePage } from '../features/auth/LinkGooglePage'
import { GoogleReturnPage } from '../features/auth/GoogleReturnPage'
import { RETURN_PATH } from '../features/auth/googleClient'
import { DeleteAccountPage } from '../features/auth/DeleteAccountPage'
import { ProfilePage } from '../features/auth/ProfilePage'
import { RegisterPage } from '../features/auth/RegisterPage'
import { FoodDetailPage } from '../features/nutrition/FoodDetailPage'
import { NewFoodPage } from '../features/nutrition/NewFoodPage'
import { RecipePage } from '../features/nutrition/RecipePage'
import { TargetPage } from '../features/target/TargetPage'
import { ExerciseProgressPage } from '../features/progress/ExerciseProgressPage'
import { StatsPage } from '../features/progress/StatsPage'
import { MeasurementsPage } from '../features/progress/MeasurementsPage'
import { GoalFormPage } from '../features/progress/GoalFormPage'
import { TargetSetupPage } from '../features/target/TargetSetupPage'
import { FoodsPage } from '../features/nutrition/FoodsPage'
import { OnboardingPage } from '../features/onboarding/OnboardingPage'
import { ExercisesPage, GoalsPage, ProgressPage } from '../features/progress/ProgressPage'
import { TodayPage } from '../features/today/TodayPage'
import { RoutineEditorPage } from '../features/training/RoutineEditorPage'
import { MyProgramPage } from '../features/training/MyProgramPage'
import { AssignedProgramPage, CoachAssignedProgramPage } from '../features/coach/AssignedProgramPage'
import { MyWorkoutsPage } from '../features/training/MyWorkoutsPage'
import { ProgramWeekPage } from '../features/training/ProgramWeekPage'
import { ProgramWorkoutPage } from '../features/training/ProgramWorkoutPage'
import { ProgressionPage } from '../features/training/ProgressionPage'
import { SuggestedProgramsPage, SuggestedWorkoutsPage } from '../features/training/SuggestionsPages'
import { TrainingPage } from '../features/training/TrainingPage'
import { StudioExercisePage } from '../features/studio/StudioExercisePage'
import { StudioFoodPage } from '../features/studio/StudioFoodPage'
import { StudioHistoryPage } from '../features/studio/StudioHistoryPage'
import { StudioHomePage } from '../features/studio/StudioHomePage'
import { StudioListPage } from '../features/studio/StudioListPage'
import { ActiveWorkoutPage } from '../features/workout/ActiveWorkoutPage'
import { HistoryPage } from '../features/workout/HistoryPage'
import { SessionDetailPage } from '../features/workout/SessionDetailPage'
import { SessionEditPage } from '../features/workout/SessionEditPage'
import { Button } from '../components/ui'
import { AddEntryPage } from '../features/diary/AddEntryPage'
import { DiaryPage } from '../features/diary/DiaryPage'
import { GroceryPage } from '../features/diary/GroceryPage'
import { MealPage } from '../features/diary/MealPage'
import { MyMealsPage } from '../features/diary/MyMealsPage'
import { SavedMealPage } from '../features/diary/SavedMealPage'
import { WeekPlanPage } from '../features/diary/WeekPlanPage'
import { ImportNutritionPage } from '../features/import/ImportNutrition'
import { ImportTrainingPage } from '../features/import/ImportTraining'
import { EntryPage } from '../features/diary/EntryPage'
import { ManualEntryPage } from '../features/diary/ManualEntryPage'
import { MealSettingsPage } from '../features/diary/MealSettingsPage'
import { useOutboxSync } from '../features/workout/sync'
import { useNativeWorkoutNotification } from '../features/workout/nativeWorkoutNotification'
import { useWebWorkoutFeedback } from '../features/workout/webRestFeedback'
import { useAuth } from '../lib/auth'
import { isInstalledApp } from '../features/site/siteConfig'
import { AppLayout } from './AppLayout'
import { canAccessAccountDeletion } from './verificationGate'
import { ShareResultPage } from '../features/coach/CoachResults'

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

export function App() {
  const { me, loading, unreachable, retry } = useAuth()
  const location = useLocation()
  const { t } = useTranslation()
  useOutboxSync(me?.id)
  useNativeWorkoutNotification(me?.id, loading || unreachable)
  useWebWorkoutFeedback(me?.id, loading || unreachable)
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
  if (location.pathname === '/lozinka/reset') return <ResetPasswordPage />
  if (location.pathname === '/potvrda-emaila') return <VerifyEmailPage />
  // Google's answer on the web, signed in or not (a sign-in, or a confirmation for a signed-in page).
  if (location.pathname === RETURN_PATH) return <GoogleReturnPage />

  // Unverified accounts must be able to delete their data before onboarding.
  if (canAccessAccountDeletion(location.pathname, !!me)) return <DeleteAccountPage />

  if (!me) {
    return (
      <Routes>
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
      </Routes>
    )
  }

  if (me.email_verification_required && !me.email_verified) {
    return <>
      <RememberInviteLink />
      <RememberCoachLink />
      <Routes>
        <Route path="*" element={<EmailVerificationPendingPage />} />
      </Routes>
    </>
  }

  // A coach starts in the coach space; their own training, food and body questions wait until they
  // open the personal space.
  if (!me.profile.onboarding_completed_at && (!me.profile.is_coach || isPersonalSpacePath(location.pathname))) {
    return <><RememberInviteLink /><RememberCoachLink /><OnboardingPage /></>
  }

  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route path="/danas" element={<TodayPage />} />
        <Route path="/trening" element={<TrainingPage />} />
        <Route path="/ishrana" element={<DiaryPage />} />
        <Route path="/napredak" element={<ProgressPage />} />
        <Route path="/trener" element={<CoachRoot />} />
        <Route path="/trener/klijenti" element={<CoachOnly><CoachClientsPage /></CoachOnly>} />
        <Route path="/trener/klijenti/:id" element={<CoachOnly><CoachClientsPage /></CoachOnly>} />
        <Route path="/trener/programi" element={<CoachOnly><CoachProgramsPage /></CoachOnly>} />
        <Route path="/trener/kalendar" element={<CoachOnly><CoachCalendarPage /></CoachOnly>} />
        <Route path="/trener/poruke" element={<CoachOnly><CoachInboxPage /></CoachOnly>} />
        <Route path="/trener/poruke/:id" element={<CoachOnly><CoachInboxPage /></CoachOnly>} />
        <Route path="/trener/arhiva/:connectionId" element={<ArchivePage />} />
        <Route path="/povezi/:code" element={<InviteLinkPage />} />
        <Route path="/treneri" element={<FindCoachPage />} />
        <Route path="/treneri/omiljeni" element={<FavoritesPage />} />
        <Route path="/treneri/uporedi" element={<ComparePage />} />
        <Route path="/trener/programi/sablon/:id" element={<CoachOnly><TemplateEditorPage /></CoachOnly>} />
        <Route path="/trener/programi/sablon/:id/progresija" element={<CoachOnly><TemplateWeekPage screen="progression" /></CoachOnly>} />
        <Route path="/trener/programi/sablon/:id/nedelja/:week" element={<CoachOnly><TemplateWeekPage screen="week" /></CoachOnly>} />
        <Route path="/trener/programi/sablon/:id/nedelja/:week/:weekday" element={<CoachOnly><TemplateWeekPage screen="workout" /></CoachOnly>} />
        <Route path="/trener/programi/dodela" element={<CoachOnly><AssignTemplatePage /></CoachOnly>} />
        <Route path="/trener/klijenti/:id/plan" element={<CoachOnly><PlanEditorPage /></CoachOnly>} />
        <Route path="/trener/klijenti/:id/trening/:workoutId" element={<CoachOnly><WorkoutReviewPage /></CoachOnly>} />
        <Route path="/trener/klijenti/:id/ishrana" element={<CoachOnly><ClientNutritionPlanPage /></CoachOnly>} />
        <Route path="/trener/klijenti/:id/nedelja" element={<CoachOnly><ClientWeekPage /></CoachOnly>} />
        <Route path="/napredak/nedelja" element={<WeekPage />} />
        <Route path="/trener/kalendar/podesavanja" element={<CoachOnly><ScheduleSettingsPage /></CoachOnly>} />
        <Route path="/trener/termin" element={me.profile.is_coach ? <Navigate to="/trener/kalendar" replace /> : <BookSessionPage />} />
        <Route path="/trener/profil" element={me.profile.is_coach ? <CoachProfilePage /> : <Navigate to="/trener" replace />} />
        <Route path="/trener/rezultat" element={<ShareResultPage />} />
        <Route path="/trener/cenovnik" element={<CoachOnly><CoachServicesPage /></CoachOnly>} />
        <Route path="/trener/cenovnik/nova" element={<CoachOnly><ServiceEditorPage /></CoachOnly>} />
        <Route path="/trener/cenovnik/:id" element={<CoachOnly><ServiceEditorPage /></CoachOnly>} />
        <Route path="/trening/istorija" element={<HistoryPage />} />
        <Route path="/trening/istorija/:id" element={<SessionDetailPage />} />
        <Route path="/trening/istorija/:id/izmena" element={<SessionEditPage />} />
        <Route path="/profil" element={<ProfilePage />} />
        <Route path="/profil/lozinka" element={<ChangePasswordPage />} />
        <Route path="/profil/google" element={<LinkGooglePage />} />
        <Route path="/profil/obroci" element={<MealSettingsPage />} />
        <Route path="/profil/obrisi-nalog" element={<DeleteAccountPage />} />
        <Route path="/ishrana/obrok" element={<MealPage />} />
        <Route path="/ishrana/plan" element={<WeekPlanPage />} />
        <Route path="/ishrana/unos" element={<ImportNutritionPage />} />
        <Route path="/trening/unos" element={<ImportTrainingPage />} />
        <Route path="/trener/programi/unos" element={<CoachOnly><ImportTrainingPage coach /></CoachOnly>} />
        <Route path="/ishrana/obroci" element={<MyMealsPage />} />
        <Route path="/ishrana/obroci/novi" element={<SavedMealPage />} />
        <Route path="/ishrana/obroci/:id" element={<SavedMealPage />} />
        <Route path="/ishrana/kupovina" element={<GroceryPage />} />
        <Route path="/ishrana/dodaj" element={<AddEntryPage />} />
        <Route path="/ishrana/stavka" element={<EntryPage />} />
        <Route path="/ishrana/rucni" element={<ManualEntryPage />} />
        <Route path="/ishrana/namirnice" element={<FoodsPage />} />
        <Route path="/ishrana/namirnice/nova" element={<NewFoodPage />} />
        <Route path="/ishrana/namirnice/:id/izmena" element={<NewFoodPage />} />
        <Route path="/ishrana/namirnice/:id" element={<FoodDetailPage />} />
        <Route path="/ishrana/recepti/novi" element={<RecipePage />} />
        <Route path="/ishrana/cilj" element={<TargetPage />} />
        <Route path="/napredak/vezba/:id" element={<ExerciseProgressPage />} />
        <Route path="/napredak/statistika" element={<StatsPage />} />
        <Route path="/napredak/vezbe" element={<ExercisesPage />} />
        <Route path="/napredak/ciljevi" element={<GoalsPage />} />
        <Route path="/napredak/merenja" element={<MeasurementsPage />} />
        <Route path="/napredak/ciljevi/novi" element={<GoalFormPage />} />
        <Route path="/ishrana/cilj/novi" element={<TargetSetupPage />} />
        <Route path="/ishrana/recepti/:id" element={<RecipePage />} />
        <Route path="/trening/program" element={<MyProgramPage />} />
        <Route path="/trening/od-trenera" element={<AssignedProgramPage />} />
        <Route path="/trening/od-trenera/:version" element={<AssignedProgramPage />} />
        <Route path="/trening/od-trenera/:version/nedelja/:week" element={<AssignedProgramPage />} />
        <Route path="/trener/klijenti/:id/program/:version" element={<CoachOnly><CoachAssignedProgramPage /></CoachOnly>} />
        <Route path="/trener/klijenti/:id/program/:version/nedelja/:week" element={<CoachOnly><CoachAssignedProgramPage /></CoachOnly>} />
        <Route path="/trening/program/progresija" element={<ProgressionPage />} />
        <Route path="/trening/program/nedelja/:week" element={<ProgramWeekPage />} />
        <Route path="/trening/moji" element={<MyWorkoutsPage />} />
        <Route path="/trening/predlozi/programi" element={<SuggestedProgramsPage />} />
        <Route path="/trening/predlozi/treninzi" element={<SuggestedWorkoutsPage />} />
        <Route path="/trening/rutine/nova" element={<RoutineEditorPage />} />
        <Route path="/trening/rutine/:id" element={<RoutineEditorPage />} />
      </Route>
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
      {/* Full screen, without the tab bar: the live workout, onboarding, and pages with their own bottom action bar. */}
      <Route path="/trener/pocetak" element={me.profile.is_coach ? <CoachProfilePage onboarding /> : <Navigate to="/trener" replace />} />
      <Route path="/t/:id" element={<ShortCoachLink />} />
      <Route path="/t/:id/qr" element={<ShortCoachLink qr />} />
      <Route path="/treneri/:id" element={<CoachPublicPage />} />
      <Route path="/trening/aktivan" element={<ActiveWorkoutPage />} />
      <Route path="/trening/program/nedelja/:week/:weekday" element={<ProgramWorkoutPage />} />
      {/* Content editors only; for everyone else these addresses do not exist (the server checks too). */}
      {me.profile.is_content_editor && <>
        <Route path="/studio" element={<StudioHomePage />} />
        <Route path="/studio/namirnice" element={<StudioListPage key="food" kind="food" />} />
        <Route path="/studio/namirnice/:id" element={<StudioFoodPage />} />
        <Route path="/studio/vezbe" element={<StudioListPage key="exercise" kind="exercise" />} />
        <Route path="/studio/vezbe/:id" element={<StudioExercisePage />} />
        <Route path="/studio/istorija" element={<StudioHistoryPage />} />
      </>}
      <Route path="*" element={<Navigate to={appHome(me)} replace />} />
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
