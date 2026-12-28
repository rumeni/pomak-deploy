import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'

import { Button, Card, FormError, LoadingScreen, ScreenHeader, SelectField } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { useAskBeforeLeaving, useReportDirty } from '../../lib/useUnsavedWarning'
import { isCollaborationChanged } from './access'
import { INTAKE_PLACES, INTAKE_TEXTS, useDeleteIntake, useMyIntake, useSaveIntake, type Intake, type IntakeAnswers, type IntakePlace } from './deskApi'

const EMPTY: IntakeAnswers = {
  goals: '', experience: '', equipment: '', activities: '', limitations: '', expectations: '', notes: '', days_per_week: null, place: '',
}
const MAX: Partial<Record<typeof INTAKE_TEXTS[number], number>> = { equipment: 400, activities: 400 }

/** The client tells the coach where he starts from. Every answer is optional and can be taken back. */
export function IntakePage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const intake = useMyIntake(true)
  const leave = () => navigate('/trener')
  const [dirty, setDirty] = useState(false)
  const back = useAskBeforeLeaving(dirty, leave)
  const data = intake.data
  return (
    <div className="min-h-full pb-12">
      <ScreenHeader title={t('desk.intake.title')} onBack={back} />
      <div className="mx-auto flex max-w-xl flex-col gap-3 px-4 py-4">
        {intake.isLoading && <LoadingScreen />}
        {intake.isError && !data && (
          <Card>
            <FormError message={t('errors.loadFailed')} />
            <Button variant="secondary" className="mt-3" onClick={() => void intake.refetch()}>{t('common.retry')}</Button>
          </Card>
        )}
        {data && !data.connection_id && <Card><p className="text-muted">{t('desk.intake.noCoach')}</p></Card>}
        {data?.connection_id && <IntakeForm key={data.connection_id} connectionId={data.connection_id} initial={data.intake} onDone={leave} onDirty={setDirty} onChanged={() => void intake.refetch()} />}
      </div>
    </div>
  )
}

function IntakeForm({ connectionId, initial, onDone, onDirty, onChanged }: { connectionId: string; initial: Intake | null; onDone: () => void; onDirty: (dirty: boolean) => void; onChanged: () => void }) {
  const { t } = useTranslation()
  const save = useSaveIntake()
  const remove = useDeleteIntake()
  const [answers, setAnswers] = useState<IntakeAnswers>(() => {
    if (!initial) return EMPTY
    const { updated_at: _updated, ...rest } = initial
    return rest
  })
  const [started] = useState(() => JSON.stringify(answers))
  useReportDirty(JSON.stringify(answers) !== started, onDirty)
  const empty = !INTAKE_TEXTS.some((f) => answers[f].trim()) && !answers.days_per_week && !answers.place
  const error = save.error ?? remove.error
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const trimmed = Object.fromEntries(INTAKE_TEXTS.map((f) => [f, answers[f].trim()])) as Pick<IntakeAnswers, typeof INTAKE_TEXTS[number]>
    save.mutate({ ...answers, ...trimmed, connection_id: connectionId }, {
      onSuccess: onDone, onError: (x) => { if (isCollaborationChanged(x)) onChanged() },
    })
  }
  const text = (field: typeof INTAKE_TEXTS[number]) => (
    <div key={field} className="flex flex-col gap-1.5">
      <label htmlFor={`intake-${field}`} className="text-sm font-medium">{t(`desk.intake.q.${field}`)}</label>
      <textarea id={`intake-${field}`} rows={2} maxLength={MAX[field] ?? 600} value={answers[field]} aria-describedby={field === 'limitations' ? 'intake-limitations-hint' : undefined}
        onChange={(e) => setAnswers((a) => ({ ...a, [field]: e.target.value }))}
        className="w-full rounded-2xl border border-line bg-card p-3 outline-none focus:border-brand" />
      {field === 'limitations' && <p id="intake-limitations-hint" className="text-xs text-muted">{t('desk.intake.limitationsHint')}</p>}
    </div>
  )
  return (
    <Card>
      <p className="mb-4 text-sm text-muted">{t('desk.intake.intro')}</p>
      <form className="flex flex-col gap-4" onSubmit={submit}>
        {text('goals')}
        {text('experience')}
        <div className="grid grid-cols-2 gap-2">
          <SelectField label={t('desk.intake.q.days_per_week')} name="intake-days" value={answers.days_per_week ?? ''}
            onChange={(e) => setAnswers((a) => ({ ...a, days_per_week: e.target.value ? Number(e.target.value) : null }))}>
            <option value="">–</option>
            {[1, 2, 3, 4, 5, 6, 7].map((n) => <option key={n} value={n}>{t('desk.intake.days', { count: n })}</option>)}
          </SelectField>
          <SelectField label={t('desk.intake.q.place')} name="intake-place" value={answers.place} onChange={(e) => setAnswers((a) => ({ ...a, place: e.target.value as IntakePlace | '' }))}>
            <option value="">–</option>
            {INTAKE_PLACES.map((p) => <option key={p} value={p}>{t(`desk.intake.place.${p}`)}</option>)}
          </SelectField>
        </div>
        {(['equipment', 'activities', 'limitations', 'expectations', 'notes'] as const).map(text)}
        <FormError message={isCollaborationChanged(error) ? t('desk.intake.coachChanged') : error ? errorMessage(error) : null} />
        <Button disabled={empty || save.isPending}>{save.isPending ? t('common.saving') : t('desk.intake.send')}</Button>
        {initial && (
          <Button type="button" variant="ghost" className="text-danger" disabled={remove.isPending}
            onClick={() => window.confirm(t('desk.intake.deleteConfirm')) && remove.mutate(connectionId, { onSuccess: onDone })}>{t('desk.intake.delete')}</Button>
        )}
      </form>
    </Card>
  )
}
