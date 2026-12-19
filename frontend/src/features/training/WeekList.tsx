import { useState, type MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'

import { BottomSheet } from '../../components/BottomSheet'
import { Button, FormError } from '../../components/ui'
import { addWeek, MAX_PROGRAM_WEEKS, programStatus, weekCompletion } from './myProgram'
import { useChangeText } from './useChangeText'
import type { ProgramEditor } from './useProgramEditor'
import { WeekOptions } from './WeekOptions'

/** "Nedelja 1, Nedelja 2 ..." of a program, adding a week, and the progression. */
export function WeekList({ editor, saveFirst = false }: {
  editor: ProgramEditor
  /** The program does not exist on the server yet: save it before opening a week of it. */
  saveFirst?: boolean
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const changeText = useChangeText(editor.routines)
  const [adding, setAdding] = useState(false)
  const { program, routines, saving, base, dated } = editor
  if (!program || !routines) return null

  const current = dated ? programStatus(program).week : null
  const names = (week: number) => program.weeks[week - 1].days.flatMap((d) => routines.find((r) => r.id === d.routine_id)?.name ?? [])
  const openWeek = (event: MouseEvent, week: number) => {
    if (!saveFirst) return
    event.preventDefault()
    editor.save(program, () => navigate(`${base}/nedelja/${week}`))
  }
  const onAdd = (copy: boolean) => {
    const next = addWeek(program, copy)
    editor.save(next, () => { setAdding(false); navigate(`${base}/nedelja/${next.weeks.length}`) })
  }

  return (
    <>
      {program.weeks.map((week, i) => {
        const number = i + 1
        const trained = names(number)
        const completion = weekCompletion(program, number)
        const more = week.changes.length - 2
        let progress = t('myProgram.noChanges')
        if (number === 1) progress = t('myProgram.startingPlan')
        else if (week.changes.length) progress = week.changes.slice(0, 2).map(changeText).join('; ') + (more > 0 ? ` +${more}` : '')
        return (
          <div key={number} className={`app-card flex items-center gap-1 !p-4 ${current === number ? 'ring-2 ring-accent' : ''}`}>
            <Link to={`${base}/nedelja/${number}`} onClick={(e) => openWeek(e, number)} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl active:bg-brand-soft">
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-lg font-bold tracking-tight">{t('myProgram.week', { week: number })}</span>
                  {current === number && <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-black">{t('myProgram.thisWeek')}</span>}
                  {dated && program.skipped_weeks?.[number] != null && <span className="text-xs text-muted">{t('myProgram.skippedWeek')}</span>}
                  {dated && completion.total > 0 && <span className="text-xs text-muted tabular-nums">{completion.done}/{completion.total}</span>}
                </span>
                <span className="block text-sm text-muted">{trained.length ? trained.join(' · ') : t('myProgram.noWorkouts')}</span>
                <span className="mt-0.5 block text-sm">{progress}</span>
              </span>
              <svg viewBox="0 0 24 24" aria-hidden className="size-5 shrink-0 text-muted" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="m9 6 6 6-6 6" /></svg>
            </Link>
            <WeekOptions editor={editor} week={number} />
          </div>
        )
      })}

      {program.weeks.length < MAX_PROGRAM_WEEKS && <Button variant="secondary" onClick={() => setAdding(true)} disabled={saving}>+ {t('myProgram.addWeek')}</Button>}

      {program.weeks.length > 1 && (
        <Link to={`${base}/progresija`} className="app-card flex items-center gap-3 !p-4 active:bg-brand-soft">
          <svg viewBox="0 0 24 24" aria-hidden className="size-7 shrink-0 text-accent" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M4 18l6-6 4 4 6-9M15 7h5v5" /></svg>
          <span className="min-w-0 flex-1">
            <span className="block font-bold">{t('myProgram.progression')}</span>
            <span className="block text-sm text-muted">{t('myProgram.progressionText')}</span>
          </span>
        </Link>
      )}

      {adding && (
        <BottomSheet label={t('myProgram.addWeek')} title={t('myProgram.week', { week: program.weeks.length + 1 })} onClose={() => setAdding(false)}>
          <div className="mt-3 flex flex-col gap-2 pb-2">
            <p className="text-sm text-muted">{t('myProgram.addWeekText')}</p>
            <FormError message={editor.error} />
            <Button onClick={() => onAdd(true)} disabled={saving}>{t('myProgram.copyWeek', { week: program.weeks.length })}</Button>
            <Button variant="secondary" onClick={() => onAdd(false)} disabled={saving}>{t('myProgram.emptyWeek')}</Button>
          </div>
        </BottomSheet>
      )}
    </>
  )
}
