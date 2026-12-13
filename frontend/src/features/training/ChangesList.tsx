import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '../../components/ui'
import type { Routine } from './api'
import { ChangeSheet } from './ChangeSheet'
import type { MyProgram } from './myProgram'
import { useChangeText } from './useChangeText'
import type { useProgramEditor } from './useProgramEditor'

/** What changes in one week of the program; tap a change to edit it. */
export function ChangesList({ editor, program, routines, week }: { editor: ReturnType<typeof useProgramEditor>; program: MyProgram; routines: Routine[]; week: number }) {
  const { t } = useTranslation()
  const changeText = useChangeText(routines)
  const [editing, setEditing] = useState<number | 'new' | null>(null)
  const changes = program.weeks[week - 1].changes
  return (
    <div className="flex flex-col gap-2">
      {changes.length === 0 && <p className="text-sm text-muted">{t('myProgram.noChanges')}</p>}
      {changes.map((change, i) => (
        <button key={i} type="button" onClick={() => setEditing(i)} className="flex min-h-12 items-center justify-between gap-3 rounded-xl bg-surface px-3 py-2 text-left text-sm font-medium ring-1 ring-line active:bg-brand-soft">
          <span className="min-w-0 break-words">{changeText(change)}</span>
          <span className="shrink-0 text-sm font-semibold text-brand-dark">{t('myProgram.change.edit')}</span>
        </button>
      ))}
      <Button variant="secondary" size="sm" onClick={() => setEditing('new')}>+ {t('myProgram.change.add')}</Button>
      {editing !== null && (
        <ChangeSheet
          program={program} week={week} routines={routines} index={editing === 'new' ? undefined : editing}
          saving={editor.saving} error={editor.error} onClose={() => setEditing(null)} onSave={(next) => editor.save(next, () => setEditing(null))}
        />
      )}
    </div>
  )
}
