import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'

import { Button, Card, FormError, LoadingScreen, ScreenHeader } from '../../components/ui'
import { addDays, formatShortDate } from '../../lib/format'
import { weekdayOf } from '../coach/plans'
import { WEEKDAYS, type Weekday } from '../coach/plansApi'
import { AddWorkoutSheet } from './AddWorkoutSheet'
import { ChangesList } from './ChangesList'
import { programStatus, removeWeek, setDay, weekStart } from './myProgram'
import { RoutineFeedback } from './RoutineFeedback'
import { useProgramEditor } from './useProgramEditor'

/** One week of the program: what is trained on which day, and what changes from the weeks before. */
export function ProgramWeekPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const [params] = useSearchParams()
  const week = Number(useParams().week)
  const editor = useProgramEditor()
  const { program, routines, today, saving, save } = editor
  const [adding, setAdding] = useState<Weekday | null>(null)
  // Back from making a new workout for a day of this week (?dan=): it goes on that day, once.
  const [created] = useState(() => {
    const id = (location.state as { createdRoutineId?: string } | null)?.createdRoutineId
    const weekday = params.get('dan')
    return id && weekday !== null && /^[0-6]$/.test(weekday) ? { id, weekday: Number(weekday) as Weekday } : null
  })
  const placed = useRef(false)
  const valid = !!program && Number.isInteger(week) && week >= 1 && week <= program.weeks.length
  useEffect(() => {
    if (!created || placed.current || !program || !valid) return
    placed.current = true
    save(setDay(program, week, created.weekday, created.id))
  }, [created, program, valid, week, save])

  const back = () => navigate('/trening/program', { replace: true })
  if (editor.failed) return <><ScreenHeader title={t('trainingHub.program')} onBack={back} /><p className="p-6 text-center text-danger">{t('training.loadFailed')}</p></>
  if (!program || !routines) return <LoadingScreen />
  if (!valid) return <Navigate to="/trening/program" replace />

  const start = weekStart(program, week)
  const current = programStatus(program, today).week === week
  const days = program.weeks[week - 1].days
  const onRemove = () => {
    if (window.confirm(t('myProgram.removeWeekConfirm', { week }))) save(removeWeek(program, week), back)
  }

  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={t('myProgram.week', { week })} onBack={back} />
      <div className="mx-auto flex max-w-xl flex-col gap-3 p-4">
        <RoutineFeedback scope={location.pathname + location.search} />
        <p className="text-sm text-muted">{program.name} · {formatShortDate(start)} – {formatShortDate(addDays(start, 6))}</p>
        <FormError message={adding === null ? editor.error : null} />

        <Card title={t('myProgram.schedule')}>
          <ul className="flex flex-col divide-y divide-line">
            {WEEKDAYS.map((weekday) => {
              const routine = routines.find((r) => r.id === days.find((d) => d.weekday === weekday)?.routine_id)
              const isToday = current && weekdayOf(new Date()) === weekday
              const dayName = t(`mySchedule.dayAria.${weekday}`)
              return (
                <li key={weekday} className="flex items-center gap-3 py-1">
                  <span className={`w-24 shrink-0 text-sm ${isToday ? 'font-bold text-accent' : 'text-muted'}`}>{dayName}</span>
                  {routine ? (
                    <Link to={`/trening/program/nedelja/${week}/${weekday}`} className="flex min-h-12 min-w-0 flex-1 items-center justify-between gap-2 rounded-xl px-2 active:bg-brand-soft">
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{routine.name}</span>
                        <span className="block text-xs text-muted">{t('training.exercises', { count: routine.exercises.length })}</span>
                      </span>
                      <svg viewBox="0 0 24 24" aria-hidden className="size-5 shrink-0 text-muted" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="m9 6 6 6-6 6" /></svg>
                    </Link>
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
        </Card>

        {week === 1 ? <p className="text-sm text-muted">{t('myProgram.week1Hint')}</p> : (
          <Card title={t('myProgram.changes')}>
            <p className="mb-3 text-sm text-muted">{t('myProgram.changesHint')}</p>
            <ChangesList editor={editor} program={program} routines={routines} week={week} />
          </Card>
        )}
        {program.weeks.length > 1 && <Button variant="ghost" className="text-danger" onClick={onRemove} disabled={saving}>{t('myProgram.removeWeek')}</Button>}
      </div>

      {adding !== null && (
        <AddWorkoutSheet
          day={`${t('myProgram.week', { week })} · ${t(`mySchedule.dayAria.${adding}`)}`} routines={routines}
          returnTo={`/trening/program/nedelja/${week}?dan=${adding}`} saving={saving} error={editor.error} onClose={() => setAdding(null)}
          onPick={(id) => save(setDay(program, week, adding, id), () => setAdding(null))}
        />
      )}
    </div>
  )
}
