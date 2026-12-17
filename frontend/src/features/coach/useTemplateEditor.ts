import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router-dom'

import { errorMessage } from '../../lib/api'
import { uuid } from '../../lib/uuid'
import { athleteToday } from '../progress/streakModel'
import { useRoutines } from '../training/api'
import type { MyProgram } from '../training/myProgram'
import type { ProgramEditor } from '../training/useProgramEditor'
import { useSaveTemplate, useTemplates } from './plansApi'

export const PROGRAMS = '/trener/programi'

export interface TemplateEditor extends ProgramEditor {
  isNew: boolean
  missing: boolean
  id: string
  notes: string
  /** Over after its last week; otherwise that week repeats. */
  ends: boolean
  saveWith: (next: MyProgram, details: { notes?: string; ends?: boolean }, onSaved?: () => void) => void
  /** The last change reached the server (for the "Saved" status). */
  saved: boolean
}

/**
 * A coach's program on the same week screens as the athlete's own ("Moj program"). Every edit is
 * saved at once; a new one is on the server from its first edit on.
 */
export function useTemplateEditor(id: string): TemplateEditor {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const templates = useTemplates()
  const routines = useRoutines()
  const save = useSaveTemplate()
  const [newId] = useState(uuid)
  const isNew = id === 'novi'
  const template = templates.data?.find((x) => x.id === id)
  // It gets its dates when it is assigned to a client; here only the order of the weeks counts.
  const starts_on = '2000-01-03'
  const program: MyProgram | undefined = isNew
    ? { name: t('coachSpace.templates.new'), starts_on, weeks: [{ days: [], changes: [] }] }
    : template && { name: template.name, starts_on, weeks: template.program_weeks, revision: template.updated_at }
  const notes = template?.notes ?? ''
  const ends = !!template?.weeks
  const realId = isNew ? newId : id
  const base = `${PROGRAMS}/sablon/${realId}`

  const saveWith: TemplateEditor['saveWith'] = (next, details, onSaved) => {
    if (!program) return
    save.mutate({
      id: realId,
      madeOn: { name: program.name, notes, program_weeks: program.weeks, ends, revision: program.revision },
      edit: {
        ...(next.name !== program.name && { name: next.name }),
        ...(next.weeks !== program.weeks && { program_weeks: next.weeks }),
        ...(details.notes !== undefined && details.notes !== notes && { notes: details.notes }),
        ...(details.ends !== undefined && { ends: details.ends }),
      },
    }, {
      onSuccess: () => {
        // The screen opens again at the program's own address; it still says the change was saved.
        if (isNew) navigate(base, { replace: true, state: { saved: true } })
        onSaved?.()
      },
    })
  }
  return {
    program, isNew, id: realId, notes, ends, base, saveWith,
    missing: !isNew && templates.isSuccess && !template,
    title: program?.name ?? '',
    dated: false,
    routines: routines.data,
    today: athleteToday(),
    failed: (!isNew && templates.isError && !templates.data) || (routines.isError && !routines.data),
    saving: save.isPending,
    saved: save.isSuccess || (save.isIdle && (location.state as { saved?: boolean } | null)?.saved === true),
    error: save.isError ? errorMessage(save.error) : null,
    save: (next, onSaved) => saveWith(next, {}, onSaved),
  }
}
