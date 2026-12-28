import { Navigate, Route, Routes } from 'react-router-dom'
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
import { BusinessPage } from '../features/coach/BusinessPage'
import { ClientExercisePage } from '../features/coach/ClientExercises'
import { IntakePage } from '../features/coach/IntakePage'
import { WeekPage } from '../features/progress/WeekPage'
import { BookSessionPage } from '../features/schedule/BookSessionPage'
import { CoachCalendarPage } from '../features/schedule/CoachCalendarPage'
import { ScheduleSettingsPage } from '../features/schedule/ScheduleSettingsPage'
import { CoachOnly, CoachRoot, InviteLinkPage, ShortCoachLink } from '../features/coach/CoachRoutes'
import { CoachPublicPage, FindCoachPage } from '../features/coach/FindCoach'
import { appHome } from '../features/coach/workspace'
import { ChangePasswordPage } from '../features/auth/ChangePasswordPage'
import { LinkGooglePage } from '../features/auth/LinkGooglePage'
import { DeleteAccountPage } from '../features/auth/DeleteAccountPage'
import { ProfilePage } from '../features/auth/ProfilePage'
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
import { AppLayout } from './AppLayout'
import { ShareResultPage } from '../features/coach/CoachResults'
import type { Me } from '../lib/types'

/** Private routes are loaded only when opening the app, not the marketing site. */
export function SignedInRoutes({ me }: { me: Me }) {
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
        <Route path="/trener/programi/sablon/:id" element={<CoachOnly><TemplateEditorPage /></CoachOnly>} />
        <Route path="/trener/programi/sablon/:id/progresija" element={<CoachOnly><TemplateWeekPage screen="progression" /></CoachOnly>} />
        <Route path="/trener/programi/sablon/:id/nedelja/:week" element={<CoachOnly><TemplateWeekPage screen="week" /></CoachOnly>} />
        <Route path="/trener/programi/sablon/:id/nedelja/:week/:weekday" element={<CoachOnly><TemplateWeekPage screen="workout" /></CoachOnly>} />
        <Route path="/trener/programi/dodela" element={<CoachOnly><AssignTemplatePage /></CoachOnly>} />
        <Route path="/trener/klijenti/:id/plan" element={<CoachOnly><PlanEditorPage /></CoachOnly>} />
        <Route path="/trener/klijenti/:id/trening/:workoutId" element={<CoachOnly><WorkoutReviewPage /></CoachOnly>} />
        <Route path="/trener/klijenti/:id/ishrana" element={<CoachOnly><ClientNutritionPlanPage /></CoachOnly>} />
        <Route path="/trener/klijenti/:id/vezba/:exerciseId" element={<CoachOnly><ClientExercisePage /></CoachOnly>} />
        <Route path="/trener/poslovanje" element={<CoachOnly><BusinessPage /></CoachOnly>} />
        <Route path="/trener/upitnik" element={me.profile.is_coach ? <Navigate to="/trener" replace /> : <IntakePage />} />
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
