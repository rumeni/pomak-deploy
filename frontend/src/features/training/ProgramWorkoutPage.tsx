import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, useNavigate, useParams } from 'react-router-dom'

import { BottomSheet } from '../../components/BottomSheet'
import { Button, FormError, LoadingScreen, ScreenHeader } from '../../components/ui'
import { useBackTo } from '../../lib/backNavigation'
import type { Weekday } from '../coach/plansApi'
import { useStartWorkout } from '../workout/useStartWorkout'
import { AddWorkoutSheet } from './AddWorkoutSheet'
import { routineInWeek, setDay } from './myProgram'
import { RoutineFeedback } from './RoutineFeedback'
import { useProgramEditor, type ProgramEditor } from './useProgramEditor'
import { WeekNumbersSheet } from './WeekNumbersSheet'
import { WorkoutSummary } from './WorkoutSummary'

type Sheet = { kind: 'edit' } | { kind: 'replace' } | { kind: 'change'; exerciseId?: string }

export function ProgramWorkoutPage() {
  return <DayWorkout editor={useProgramEditor()} />
}

/** A workout on a day of the program, with that week's numbers: edit it or (in one's own program) start it. */
export function DayWorkout({ editor }: { editor: ProgramEditor }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const params = useParams()
  const week = Number(params.week)
  const weekday = Number(params.weekday) as Weekday
  const { program, routines, saving } = editor
  const start = useStartWorkout()
  const [starting, setStarting] = useState(false)
  const [sheet, setSheet] = useState<Sheet | null>(null)

  const weekUrl = `${editor.base}/nedelja/${week}`
  const here = `${weekUrl}/${weekday}`
  const back = useBackTo(weekUrl)
  if (editor.failed) return <><ScreenHeader title={editor.title} onBack={back} /><p className="p-6 text-center text-danger">{t('training.loadFailed')}</p></>
  if (!program || !routines) return <LoadingScreen />
  const routineId = program.weeks[week - 1]?.days.find((d) => d.weekday === weekday)?.routine_id
  const routine = routines.find((r) => r.id === routineId)
  if (!routine) return <Navigate to={weekUrl} replace />

  const slot = program.next_slot
  const planned = {
    ...routineInWeek(routine, program.weeks, week),
    ...(editor.dated && slot ? { personal_slot: {
      program_id: slot.program_id, starts_on: slot.starts_on, week, weekday,
      // A manually selected other week/day is a valid workout, not the next occurrence.
      cycle: slot.week === week && slot.weekday === weekday && slot.routine_id === routine.id ? slot.cycle : -1,
    } } : {}),
  }
  const day = `${t('myProgram.week', { week })} · ${t('myProgram.workout')} ${weekday + 1}`
  const close = () => setSheet(null)
  const onStart = async () => {
    setStarting(true)
    try {
      await start(planned, { planFirst: true })
    } finally {
      setStarting(false)
    }
  }

  return (
    <div className="min-h-full pb-36">
      <ScreenHeader title={routine.name} onBack={back} />
      <div className="mx-auto flex max-w-xl flex-col gap-3 p-4">
        <RoutineFeedback scope={here} />
        <p className="text-sm text-muted">{day}</p>
        {planned.notes && <p className="whitespace-pre-line break-words rounded-2xl bg-card p-3 text-sm ring-1 ring-line">{planned.notes}</p>}
        <section className="app-card !py-2">
          <WorkoutSummary
            exercises={planned.exercises}
            before={week > 1 ? routine.exercises : undefined}
            action={week > 1 ? (item) => (
              <button
                type="button" onClick={() => setSheet({ kind: 'change', exerciseId: item.exercise.id })} aria-label={t('myProgram.changeExercise', { name: item.exercise.name })}
                className="min-h-11 shrink-0 rounded-xl px-2 text-sm font-semibold text-brand-dark active:bg-brand-soft"
              >
                {t('myProgram.change.edit')}
              </button>
            ) : undefined}
          />
        </section>
      </div>

      <div className="pb-safe fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-xl gap-2 p-3">
          <Button variant="secondary" className="flex-1 !px-2" onClick={() => setSheet({ kind: 'edit' })}>{t('myProgram.editWorkout')}</Button>
          {editor.dated && <Button className="flex-1 !px-2" onClick={() => void onStart()} disabled={starting || !planned.exercises.length}>{t('myProgram.startWorkout')}</Button>}
        </div>
      </div>

      {sheet?.kind === 'edit' && (
        <BottomSheet label={t('myProgram.editWorkout')} kicker={day} title={t('myProgram.editWorkout')} onClose={close}>
          <div className="mt-3 flex flex-col gap-2 pb-2">
            {week > 1 && <EditOption title={t('myProgram.edit.change')} text={t('myProgram.edit.changeText', { week })} onClick={() => setSheet({ kind: 'change' })} />}
            <EditOption
              title={t('myProgram.edit.exercises')} text={t(program.weeks.length > 1 ? 'myProgram.edit.exercisesText' : 'myProgram.edit.exercisesTextOne')}
              onClick={() => navigate(`/trening/rutine/${routine.id}`, { state: { from: here } })}
            />
            <EditOption title={t('myProgram.edit.replace')} text={t('myProgram.edit.replaceText')} onClick={() => setSheet({ kind: 'replace' })} />
            <FormError message={editor.error} />
            <Button variant="ghost" className="text-danger" disabled={saving} onClick={() => editor.save(setDay(program, week, weekday, null), back)}>{t('myProgram.edit.remove')}</Button>
          </div>
        </BottomSheet>
      )}
      {sheet?.kind === 'replace' && (
        <AddWorkoutSheet
          day={day} routines={editor.dated ? routines : routines.filter((r) => r.exercises.length)} except={routine.id} returnTo={`${weekUrl}?dan=${weekday}`} saving={saving} error={editor.error} onClose={close}
          onPick={(id) => editor.save(setDay(program, week, weekday, id), close)}
        />
      )}
      {sheet?.kind === 'change' && (
        <WeekNumbersSheet editor={editor} program={program} routines={routines} week={week} openAt={{ routineId: routine.id, exerciseId: sheet.exerciseId }} onClose={close} />
      )}
    </div>
  )
}

function EditOption({ title, text, onClick }: { title: string; text: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="rounded-2xl bg-card p-4 text-left ring-1 ring-line active:bg-brand-soft">
      <span className="block font-semibold">{title}</span>
      <span className="block text-sm text-muted">{text}</span>
    </button>
  )
}
