import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'

import { BottomSheet } from '../../components/BottomSheet'
import { Button, Field, FormError, LoadingScreen, ScreenHeader, SelectField } from '../../components/ui'
import { useBackTo } from '../../lib/backNavigation'
import { useAuth } from '../../lib/auth'
import { addDays, formatShortDate } from '../../lib/format'
import { useMyPlan } from '../coach/plansApi'
import { mondayOf } from '../progress/week'
import { addWeek, MAX_PROGRAM_WEEKS, programStatus, weekStart, type MyProgram } from './myProgram'
import { useDeleteMyProgram } from './myProgramApi'
import { useChangeText } from './useChangeText'
import { useProgramEditor } from './useProgramEditor'

/** Trening → Moj program: the weeks one under another, then "add a week". */
export function MyProgramPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { me } = useAuth()
  const editor = useProgramEditor()
  const coachPlan = useMyPlan(!!me && !me.profile.is_coach)
  const remove = useDeleteMyProgram()
  const changeText = useChangeText(editor.routines)
  const [adding, setAdding] = useState(false)
  const { program, routines, today, saving } = editor

  const back = useBackTo('/trening')
  if (editor.failed) return <><ScreenHeader title={t('trainingHub.program')} onBack={back} /><p className="p-6 text-center text-danger">{t('training.loadFailed')}</p></>
  if (!program || !routines) return <LoadingScreen />

  const status = programStatus(program, today)
  const monday = mondayOf(today)
  const starts = [...new Set([program.starts_on, ...[0, 1, 2, 3, 4].map((n) => addDays(monday, n * 7))])].sort()
  const names = (week: number) => program.weeks[week - 1].days.flatMap((d) => routines.find((r) => r.id === d.routine_id)?.name ?? [])

  const onAdd = (copy: boolean) => {
    const next = addWeek(program, copy, today)
    editor.save(next, () => { setAdding(false); navigate(`/trening/program/nedelja/${next.weeks.length}`) })
  }
  const onDelete = () => {
    if (window.confirm(t('myProgram.deleteConfirm', { name: program.name }))) remove.mutate()
  }

  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={t('trainingHub.program')} onBack={back} />
      <div className="mx-auto flex max-w-xl flex-col gap-3 p-4">
        <NameAndStart key={program.revision ?? 'new'} program={program} starts={starts} saving={saving} onSave={editor.save} />
        {!!coachPlan.data?.current_version_id && <p className="rounded-xl bg-brand-soft p-3 text-sm text-brand-dark">{t('myProgram.coachPlanNote')}</p>}
        {status.state === 'repeating' && <p className="rounded-xl bg-brand-soft p-3 text-sm text-brand-dark">{t('myProgram.repeating')}</p>}
        <FormError message={adding ? null : editor.error} />

        {program.weeks.map((week, i) => {
          const number = i + 1
          const trained = names(number)
          const more = week.changes.length - 2
          let progress = t('myProgram.noChanges')
          if (number === 1) progress = t('myProgram.startingPlan')
          else if (week.changes.length) progress = week.changes.slice(0, 2).map(changeText).join('; ') + (more > 0 ? ` +${more}` : '')
          return (
            <Link key={number} to={`/trening/program/nedelja/${number}`} className={`app-card flex items-center gap-3 !p-4 active:bg-brand-soft ${status.week === number ? 'ring-2 ring-accent' : ''}`}>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-lg font-bold tracking-tight">{t('myProgram.week', { week: number })}</span>
                  {status.week === number && <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-black">{t('myProgram.thisWeek')}</span>}
                  <span className="text-xs text-muted">{formatShortDate(weekStart(program, number))}</span>
                </span>
                <span className="block text-sm text-muted">{trained.length ? trained.join(' · ') : t('myProgram.noWorkouts')}</span>
                <span className="mt-0.5 block text-sm">{progress}</span>
              </span>
              <svg viewBox="0 0 24 24" aria-hidden className="size-5 shrink-0 text-muted" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="m9 6 6 6-6 6" /></svg>
            </Link>
          )
        })}

        {program.weeks.length < MAX_PROGRAM_WEEKS && <Button variant="secondary" onClick={() => setAdding(true)} disabled={saving}>+ {t('myProgram.addWeek')}</Button>}

        {program.weeks.length > 1 && (
          <Link to="/trening/program/progresija" className="app-card flex items-center gap-3 !p-4 active:bg-brand-soft">
            <svg viewBox="0 0 24 24" aria-hidden className="size-7 shrink-0 text-accent" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M4 18l6-6 4 4 6-9M15 7h5v5" /></svg>
            <span className="min-w-0 flex-1">
              <span className="block font-bold">{t('myProgram.progression')}</span>
              <span className="block text-sm text-muted">{t('myProgram.progressionText')}</span>
            </span>
          </Link>
        )}

        {!editor.isNew && <Button variant="ghost" className="mt-4 text-danger" onClick={onDelete} disabled={remove.isPending}>{t('myProgram.delete')}</Button>}
      </div>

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
    </div>
  )
}

function NameAndStart({ program, starts, saving, onSave }: { program: MyProgram; starts: string[]; saving: boolean; onSave: (next: MyProgram) => void }) {
  const { t } = useTranslation()
  const [name, setName] = useState(program.name)
  const saveName = () => {
    const clean = name.trim()
    if (!clean) setName(program.name)
    else if (clean !== program.name) onSave({ ...program, name: clean })
  }
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
      <Field label={t('myProgram.name')} name="program-name" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} onBlur={saveName} />
      <SelectField
        label={t('myProgram.startsOn')} name="program-start" value={program.starts_on} disabled={saving}
        onChange={(e) => onSave({ ...program, name: name.trim() || program.name, starts_on: e.target.value })}
      >
        {starts.map((day) => <option key={day} value={day}>{formatShortDate(day)}</option>)}
      </SelectField>
    </div>
  )
}
