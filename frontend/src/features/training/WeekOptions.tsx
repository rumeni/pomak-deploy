import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { BottomSheet } from '../../components/BottomSheet'
import { Button, FormError } from '../../components/ui'
import { MoreButton } from './MoreButton'
import { removeWeek } from './myProgram'
import type { ProgramEditor } from './useProgramEditor'

/** Delete a week directly from the overview or progression, using the same edit as the week page. */
export function WeekOptions({ editor, week }: { editor: ProgramEditor; week: number }) {
  const { t } = useTranslation()
  const [opened, setOpened] = useState<{ revision: string | null | undefined } | null>(null)
  const { program, saving, error, save } = editor
  if (!program || program.weeks.length <= 1) return null

  const name = t('myProgram.week', { week })
  const close = () => setOpened(null)
  const stale = opened !== null && opened.revision !== program.revision
  return (
    <>
      <MoreButton name={name} disabled={saving} onClick={() => setOpened({ revision: program.revision })} />
      {opened && (
        <BottomSheet label={t('myProgram.removeWeek')} title={t('myProgram.removeWeek')} kicker={name} onClose={close}>
          <div className="mt-3 flex flex-col gap-3">
            <p className="text-sm text-muted">{t('myProgram.removeWeekConfirm', { week })}</p>
            <FormError message={stale ? t('coachSpace.plan.staleEdit') : error} />
            <Button variant="danger" disabled={saving || stale} onClick={() => save(removeWeek(program, week), close)}>{t('myProgram.removeWeek')}</Button>
            <Button variant="secondary" onClick={close}>{t('common.close')}</Button>
          </div>
        </BottomSheet>
      )}
    </>
  )
}
