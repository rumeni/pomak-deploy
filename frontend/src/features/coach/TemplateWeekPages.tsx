import { Navigate, useParams } from 'react-router-dom'

import { WeekEditor } from '../training/ProgramWeekPage'
import { DayWorkout } from '../training/ProgramWorkoutPage'
import { ProgressionEditor } from '../training/ProgressionPage'
import { PROGRAMS, useTemplateEditor } from './useTemplateEditor'

/** The weeks of a coach's program, on the athlete's own screens. */
export function TemplateWeekPage({ screen }: { screen: 'week' | 'workout' | 'progression' }) {
  const editor = useTemplateEditor(useParams().id ?? '')
  // Not saved yet (an address opened directly), or deleted meanwhile.
  if (editor.isNew || editor.missing) return <Navigate to={PROGRAMS} replace />
  if (screen === 'week') return <WeekEditor editor={editor} />
  return screen === 'workout' ? <DayWorkout editor={editor} /> : <ProgressionEditor editor={editor} />
}
