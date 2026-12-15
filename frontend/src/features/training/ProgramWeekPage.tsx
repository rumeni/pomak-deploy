import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom'

import { ActionFeedback } from '../../components/ActionFeedback'
import { Button, Card, FormError, LoadingScreen, ScreenHeader } from '../../components/ui'
import { useBackTo } from '../../lib/backNavigation'
import { addDays, formatShortDate } from '../../lib/format'
import { weekdayOf } from '../coach/plans'
import { WEEKDAYS, type Weekday } from '../coach/plansApi'
import { useLongPress } from '../../lib/useLongPress'
import { AddWorkoutSheet } from './AddWorkoutSheet'
import type { Routine } from './api'
import { ChangesList } from './ChangesList'
import { MoreButton } from './MoreButton'
import { programStatus, removeWeek, setDay, weekStart } from './myProgram'
import { RoutineFeedback } from './RoutineFeedback'
import { useProgramEditor, type ProgramEditor } from './useProgramEditor'
import { WorkoutOptions } from './WorkoutOptions'

export function ProgramWeekPage() {
  return <WeekEditor editor={useProgramEditor()} />
}

/** One week of the program: what is trained on which day, and what changes from the weeks before. */
export function WeekEditor({ editor }: { editor: ProgramEditor }) {
  const { t } = useTranslation()
  const location = useLocation()
  const [params] = useSearchParams()
  const week = Number(useParams().week)
  const { program, routines, today, saving, save, base, dated } = editor
  const [adding, setAdding] = useState<Weekday | null>(null)
  const [held, setHeld] = useState<{ weekday: Weekday; routine: Routine } | null>(null)
  const [removed, setRemoved] = useState<{ weekday: Weekday; routine: Routine } | null>(null)
  const forget = useCallback(() => setRemoved(null), [])
  // Back from making a new workout for a day of this week (?dan=): it goes on that day, once.
  // Kept apart from the location: the message about the saved workout clears its state.
  const incoming = (location.state as { createdRoutineId?: string } | null)?.createdRoutineId
  const [created, setCreated] = useState<{ id: string; weekday: Weekday } | null>(null)
  const day = params.get('dan')
  if (incoming && incoming !== created?.id && day !== null && /^[0-6]$/.test(day)) setCreated({ id: incoming, weekday: Number(day) as Weekday })
  const placed = useRef<string | null>(null)
  const valid = !!program && Number.isInteger(week) && week >= 1 && week <= program.weeks.length
  useEffect(() => {
    if (!created || placed.current === created.id || !program || !valid) return
    placed.current = created.id
    save(setDay(program, week, created.weekday, created.id))
  }, [created, program, valid, week, save])

  const back = useBackTo(base)
  if (editor.failed) return <><ScreenHeader title={editor.title} onBack={back} /><p className="p-6 text-center text-danger">{t('training.loadFailed')}</p></>
  if (!program || !routines) return <LoadingScreen />
  if (!valid) return <Navigate to={base} replace />

  const start = weekStart(program, week)
  const current = dated && programStatus(program, today).week === week
  const days = program.weeks[week - 1].days
  const notes = program.weeks[week - 1].notes ?? []
  const onRemove = () => {
    if (window.confirm(t('myProgram.removeWeekConfirm', { week }))) save(removeWeek(program, week), back)
  }

  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={t('myProgram.week', { week })} onBack={back} />
      <div className="mx-auto flex max-w-xl flex-col gap-3 p-4">
        <RoutineFeedback scope={location.pathname + location.search} />
        <p className="text-sm text-muted">{program.name}{dated && ` · ${formatShortDate(start)} – ${formatShortDate(addDays(start, 6))}`}</p>
        <FormError message={adding === null && !held ? editor.error : null} />

        <Card title={t('myProgram.schedule')}>
          <ul className="flex flex-col divide-y divide-line">
            {WEEKDAYS.map((weekday) => {
              const routine = routines.find((r) => r.id === days.find((d) => d.weekday === weekday)?.routine_id)
              const isToday = current && weekdayOf(new Date()) === weekday
              const dayName = t(`mySchedule.dayAria.${weekday}`)
              return (
                <li key={weekday} className="flex items-center gap-1 py-1">
                  <span className={`w-24 shrink-0 text-sm ${isToday ? 'font-bold text-accent' : 'text-muted'}`}>{dayName}</span>
                  {routine ? (
                    <>
                    <DayLink to={`${base}/nedelja/${week}/${weekday}`} onHold={() => setHeld({ weekday, routine })}>
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{routine.name}</span>
                        <span className="block text-xs text-muted">{t('training.exercises', { count: routine.exercises.length })}</span>
                      </span>
                      <svg viewBox="0 0 24 24" aria-hidden className="size-5 shrink-0 text-muted" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="m9 6 6 6-6 6" /></svg>
                    </DayLink>
                    <MoreButton name={`${routine.name}, ${dayName}`} onClick={() => setHeld({ weekday, routine })} />
                    </>
                  ) : (
                    <button
                      type="button" disabled={saving} onClick={() => setAdding(weekday)} aria-label={t('myProgram.addWorkoutOn', { day: dayName })}
                      className="flex min-h-12 min-w-0 flex-1 items-center justify-between gap-2 rounded-xl px-2 text-left active:bg-brand-soft"
                    >
                      <span className="text-sm text-muted">{t('coachSpace.templates.rest')}</span>
                      <span className="text-sm font-semibold text-brand-dark">+ {t('myProgram.workout')}</span>
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
          {days.length > 0 && <p className="mt-2 hidden text-sm text-muted [@media(pointer:coarse)]:block">{t('workoutOptions.holdHintDay')}</p>}
        </Card>

        {notes.length > 0 && (
          // Words of the program for this week only (a deload, a tempo): shown with the workout too.
          <Card title={t('myProgram.notes')}>
            <ul className="flex flex-col gap-2 text-sm">
              {notes.map((note, i) => {
                const routine = routines.find((r) => r.id === note.routine_id)
                const exercise = note.exercise_id ? routine?.exercises.find((e) => e.exercise.id === note.exercise_id)?.exercise.name : undefined
                const label = [routine?.name, exercise].filter(Boolean).join(' · ')
                return <li key={i} className="[overflow-wrap:anywhere]">{label && <span className="block text-muted">{label}</span>}{note.text}</li>
              })}
            </ul>
          </Card>
        )}
        {week === 1 ? <p className="text-sm text-muted">{t('myProgram.week1Hint')}</p> : (
          <Card title={t('myProgram.changes')}>
            <p className="mb-3 text-sm text-muted">{t('myProgram.changesHint')}</p>
            <ChangesList editor={editor} program={program} routines={routines} week={week} />
          </Card>
        )}
        {program.weeks.length > 1 && <Button variant="ghost" className="text-danger" onClick={onRemove} disabled={saving}>{t('myProgram.removeWeek')}</Button>}
      </div>

      {held && (
        <WorkoutOptions
          kicker={`${t('myProgram.week', { week })} · ${t(`mySchedule.dayAria.${held.weekday}`)}`} title={held.routine.name}
          editTo={`/trening/rutine/${held.routine.id}`} from={`${base}/nedelja/${week}`}
          editNote={program.weeks.length > 1 ? t('workoutOptions.editAllWeeks') : undefined} removeLabel={t('myProgram.edit.remove')}
          busy={saving} error={editor.error} onClose={() => setHeld(null)}
          onRemove={() => save(setDay(program, week, held.weekday, null), () => { setRemoved(held); setHeld(null) })}
        />
      )}
      {removed && (
        <ActionFeedback
          floating kind="info" message={t('workoutOptions.removedFromDay', { day: t(`mySchedule.dayAria.${removed.weekday}`) })} detail={removed.routine.name}
          action={{ label: t('workoutOptions.undo'), disabled: saving, onClick: () => save(setDay(program, week, removed.weekday, removed.routine.id), forget) }}
          onDismiss={forget}
        />
      )}
      {adding !== null && (
        <AddWorkoutSheet
          day={`${t('myProgram.week', { week })} · ${t(`mySchedule.dayAria.${adding}`)}`} routines={dated ? routines : routines.filter((r) => r.exercises.length)}
          returnTo={`${base}/nedelja/${week}?dan=${adding}`} saving={saving} error={editor.error} onClose={() => setAdding(null)}
          onPick={(id) => save(setDay(program, week, adding, id), () => setAdding(null))}
        />
      )}
    </div>
  )
}

function DayLink({ to, onHold, children }: { to: string; onHold: () => void; children: ReactNode }) {
  const hold = useLongPress(onHold)
  return <Link to={to} draggable={false} {...hold} className="flex min-h-12 min-w-0 flex-1 items-center justify-between gap-2 rounded-xl px-2 active:bg-brand-soft">{children}</Link>
}
