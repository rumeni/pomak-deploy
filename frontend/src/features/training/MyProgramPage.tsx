import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, Field, FormError, LoadingScreen, ScreenHeader, SelectField } from '../../components/ui'
import { useBackTo } from '../../lib/backNavigation'
import { useAuth } from '../../lib/auth'
import { addDays, formatShortDate } from '../../lib/format'
import { useMyPlan } from '../coach/plansApi'
import { mondayOf } from '../progress/week'
import { programStatus, type MyProgram } from './myProgram'
import { useDeleteMyProgram } from './myProgramApi'
import { useProgramEditor } from './useProgramEditor'
import { WeekList } from './WeekList'

/** Trening → Moj program: the weeks one under another, then "add a week". */
export function MyProgramPage() {
  const { t } = useTranslation()
  const { me } = useAuth()
  const editor = useProgramEditor()
  const coachPlan = useMyPlan(!!me && !me.profile.is_coach)
  const remove = useDeleteMyProgram()
  const { program, routines, today, saving } = editor

  const back = useBackTo('/trening')
  if (editor.failed) return <><ScreenHeader title={t('trainingHub.program')} onBack={back} /><p className="p-6 text-center text-danger">{t('training.loadFailed')}</p></>
  if (!program || !routines) return <LoadingScreen />

  const status = programStatus(program, today)
  const monday = mondayOf(today)
  const starts = [...new Set([program.starts_on, ...[0, 1, 2, 3, 4].map((n) => addDays(monday, n * 7))])].sort()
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
        <FormError message={editor.error} />

        <WeekList editor={editor} />

        {!editor.isNew && <Button variant="ghost" className="mt-4 text-danger" onClick={onDelete} disabled={remove.isPending}>{t('myProgram.delete')}</Button>}
      </div>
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
