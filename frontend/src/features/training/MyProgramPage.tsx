import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, Field, FormError, LoadingScreen, ScreenHeader } from '../../components/ui'
import { useBackTo } from '../../lib/backNavigation'
import { errorMessage } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { useMyPlan } from '../coach/plansApi'
import { programStatus, type MyProgram } from './myProgram'
import { useDeleteMyProgram, useSkipMyProgramWeek } from './myProgramApi'
import { useProgramEditor } from './useProgramEditor'
import { WeekList } from './WeekList'

/** Trening → Moj program: the weeks one under another, then "add a week". */
export function MyProgramPage() {
  const { t } = useTranslation()
  const { me } = useAuth()
  const editor = useProgramEditor()
  const coachPlan = useMyPlan(!!me && !me.profile.is_coach)
  const remove = useDeleteMyProgram()
  const skip = useSkipMyProgramWeek()
  const { program, routines, saving } = editor

  const back = useBackTo('/trening')
  if (editor.failed) return <><ScreenHeader title={t('trainingHub.program')} onBack={back} /><p className="p-6 text-center text-danger">{t('training.loadFailed')}</p></>
  if (!program || !routines) return <LoadingScreen />

  const status = programStatus(program)
  const onDelete = () => {
    if (window.confirm(t('myProgram.deleteConfirm', { name: program.name }))) remove.mutate()
  }

  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={t('trainingHub.program')} onBack={back} />
      <div className="mx-auto flex max-w-xl flex-col gap-3 p-4">
        <ProgramName key={program.revision ?? 'new'} program={program} saving={saving} onSave={editor.save} />
        {!!coachPlan.data?.current_version_id && <p className="rounded-xl bg-brand-soft p-3 text-sm text-brand-dark">{t('myProgram.coachPlanNote')}</p>}
        {status.state === 'repeating' && <p className="rounded-xl bg-brand-soft p-3 text-sm text-brand-dark">{t('myProgram.repeating')}</p>}
        <FormError message={editor.error} />

        <WeekList editor={editor} />
        {program.next_slot && program.weeks.slice(program.next_slot.week).some((week) => week.days.length > 0) &&
          <Button variant="secondary" disabled={saving || skip.isPending} onClick={() => {
            if (program.next_slot && window.confirm(t('myProgram.skipWeekConfirm'))) skip.mutate(program.next_slot)
          }}>{t('myProgram.skipWeek')}</Button>}
        <FormError message={skip.isError ? errorMessage(skip.error) : null} />

        {!editor.isNew && <Button variant="ghost" className="mt-4 text-danger" onClick={onDelete} disabled={remove.isPending}>{t('myProgram.delete')}</Button>}
      </div>
    </div>
  )
}

function ProgramName({ program, saving, onSave }: { program: MyProgram; saving: boolean; onSave: (next: MyProgram) => void }) {
  const { t } = useTranslation()
  const [name, setName] = useState(program.name)
  const saveName = () => {
    const clean = name.trim()
    if (!clean) setName(program.name)
    else if (clean !== program.name) onSave({ ...program, name: clean })
  }
  return <Field label={t('myProgram.name')} name="program-name" value={name} maxLength={100} disabled={saving} onChange={(e) => setName(e.target.value)} onBlur={saveName} />
}
