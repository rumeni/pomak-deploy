import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'

import { Button, FormError } from '../../components/ui'
import type { Routine } from './api'
import { newProgram, spreadOverWeek } from './myProgram'
import { programRoutineIds, type Program } from './programs'
import { useProgramEditor } from './useProgramEditor'
import { useFirstImportIds } from './usePrograms'

/** Puts the added workouts of a suggested program on the days of week 1 of "Moj program". */
export function UseAsProgram({ program, routines }: { program: Program; routines: Routine[] | undefined }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const editor = useProgramEditor()
  const firstImportIds = useFirstImportIds()
  const ids = programRoutineIds(program, routines, firstImportIds.data?.[program.key])
  // Without the IDs a renamed workout could land on the wrong day.
  if (!ids || !editor.program || firstImportIds.isPending) return null

  const onUse = () => {
    if (!editor.isNew && !window.confirm(t('myProgram.replaceConfirm', { name: editor.program!.name }))) return
    editor.save(
      { ...newProgram(program.name, editor.today, spreadOverWeek(ids, program.days)), revision: editor.program!.revision },
      () => navigate('/trening/program'),
    )
  }
  return (
    <>
      <Button onClick={onUse} disabled={editor.saving}>{editor.saving ? t('common.saving') : t('myProgram.useSuggested')}</Button>
      <FormError message={editor.error} />
    </>
  )
}
