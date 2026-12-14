import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router-dom'

import { Button, Field, FormError, LoadingScreen, ScreenHeader, Segmented } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { useBackTo } from '../../lib/backNavigation'
import { WeekList } from '../training/WeekList'
import { useArchiveTemplate } from './plansApi'
import { PROGRAMS, useTemplateEditor, type TemplateEditor } from './useTemplateEditor'

/** A coach's program: Nedelja 1, Nedelja 2 ... as in the athlete's own program, then who gets it. */
export function TemplateEditorPage() {
  const { t } = useTranslation()
  const editor = useTemplateEditor(useParams().id ?? 'novi')
  const back = useBackTo(PROGRAMS)
  const problem = editor.missing ? 'coachSpace.templates.notFound' : editor.failed ? 'errors.loadFailed' : null
  if (problem) return <><ScreenHeader title={t('coachSpace.templates.title')} onBack={back} /><p className="p-6 text-center text-danger">{t(problem)}</p></>
  if (!editor.program || !editor.routines) return <LoadingScreen />
  return <Editor editor={editor} program={editor.program} back={back} />
}

function Editor({ editor, program, back }: { editor: TemplateEditor; program: NonNullable<TemplateEditor['program']>; back: () => void }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const archive = useArchiveTemplate()
  const [name, setName] = useState(editor.isNew ? '' : program.name)
  const [notes, setNotes] = useState(editor.notes)
  const { isNew, saving, ends } = editor
  // Whatever is saved next carries the name and the note as typed so far.
  const draft = { ...program, name: name.trim() || program.name }
  const details = { notes: notes.trim() }
  const saveTexts = () => {
    if (isNew ? !!name.trim() || !!details.notes : draft.name !== program.name || details.notes !== editor.notes) editor.saveWith(draft, details)
  }
  const weeks = { ...editor, program: draft, save: (next: typeof draft, onSaved?: () => void) => editor.saveWith(next, details, onSaved) }
  const hasWorkouts = program.weeks.some((week) => week.days.length)

  return (
    <div className="min-h-full pb-12">
      <ScreenHeader title={isNew ? t('coachSpace.templates.newTitle') : program.name} onBack={back} />
      <div className="mx-auto flex max-w-xl flex-col gap-3 p-4">
        <Field label={t('myProgram.name')} name="template-name" value={name} placeholder={program.name} maxLength={100} onChange={(e) => setName(e.target.value)} onBlur={saveTexts} />
        <FormError message={editor.error ?? (archive.error ? errorMessage(archive.error) : null)} />

        <WeekList editor={weeks} saveFirst={isNew} />

        <Segmented
          legend={t('coachSpace.templates.afterLast')}
          options={[{ value: 'repeat', label: t('coachSpace.templates.repeats') }, { value: 'end', label: t('coachSpace.templates.ends') }]}
          value={ends ? 'end' : 'repeat'}
          onChange={(value) => editor.saveWith(draft, { ...details, ends: value === 'end' })}
        />
        <div className="flex flex-col gap-1.5">
          <label htmlFor="template-notes" className="text-sm font-medium">{t('coachSpace.templates.notes')} ({t('common.optional')})</label>
          <textarea id="template-notes" rows={3} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={saveTexts} className="w-full rounded-2xl border border-line bg-card p-3 outline-none focus:border-brand" />
        </div>

        {!isNew && (
          <>
            {hasWorkouts
              ? <Link to={`${PROGRAMS}/dodela?sablon=${editor.id}`} className="app-button app-button-primary mt-2 flex min-h-12 items-center justify-center bg-brand font-semibold text-white">{t('coachSpace.templates.assign')}</Link>
              : <p className="text-sm text-muted">{t('coachSpace.templates.addWorkoutFirst')}</p>}
            <p className="text-xs text-muted">{t('coachSpace.templates.copiesHint')}</p>
            <Button
              variant="ghost" className="text-danger" disabled={archive.isPending || saving}
              onClick={() => {
                if (window.confirm(t('coachSpace.templates.deleteConfirm', { name: program.name }))) archive.mutate(editor.id, { onSuccess: () => navigate(PROGRAMS, { replace: true }) })
              }}
            >{t('coachSpace.templates.delete')}</Button>
          </>
        )}
      </div>
    </div>
  )
}
