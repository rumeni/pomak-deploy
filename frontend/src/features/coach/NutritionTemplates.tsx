import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, Field, FormError, selectClass } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { uuid } from '../../lib/uuid'
import { useEditNutritionTemplates, useNutritionTemplates } from './nutritionPlanApi'
import { sameAttempt, weeklyInput, type Attempt, type WeeklyItem } from './weeklyNutrition'

/** Whole weeks kept by the coach for other clients: use one, or keep this one. */
export function NutritionTemplates({ items, onLoad }: { items: WeeklyItem[]; onLoad: (items: WeeklyItem[]) => void }) {
  const { t } = useTranslation()
  const templates = useNutritionTemplates()
  const edit = useEditNutritionTemplates()
  const [id, setId] = useState('')
  const [name, setName] = useState('')
  const [attempt, setAttempt] = useState<Attempt | null>(null)
  const [saved, setSaved] = useState(false)
  const selected = templates.data?.find((x) => x.id === id)
  const save = (kind: 'create' | 'replace') => {
    const body = { name: name.trim(), items: weeklyInput(items) }
    const next = sameAttempt(attempt, body, uuid)
    if (kind === 'create') setAttempt(next)
    setSaved(false)
    edit.mutate({ kind, id: kind === 'create' ? next.id : id, ...body }, { onSuccess: (template) => { setId(template!.id); setAttempt(null); setSaved(true) } })
  }
  return (
    <details className="rounded-2xl bg-card px-4 ring-1 ring-line">
      <summary className="flex min-h-12 cursor-pointer items-center font-semibold">{t('coachSpace.weekNutrition.templates')}</summary>
      <fieldset disabled={edit.isPending} className="flex min-w-0 flex-col gap-2 pb-4">
        {templates.isError && <FormError message={t('errors.loadFailed')} />}
        <label className="text-sm font-medium">{t('coachSpace.weekNutrition.template')}
          <select className={`${selectClass} mt-1 w-full`} value={id} onChange={(e) => { setId(e.target.value); setName(templates.data?.find((x) => x.id === e.target.value)?.name ?? ''); setSaved(false) }}>
            <option value="">—</option>
            {templates.data?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </label>
        {selected && <Button variant="secondary" onClick={() => { if (!items.length || window.confirm(t('coachSpace.weekNutrition.loadConfirm'))) onLoad(selected.items) }}>{t('coachSpace.weekNutrition.load')}</Button>}
        <Field label={t('coachSpace.weekNutrition.templateName')} name="template" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
        <Button variant="secondary" disabled={!name.trim() || !items.length} onClick={() => save('create')}>{t('coachSpace.weekNutrition.saveTemplate')}</Button>
        {selected && (
          <>
            <Button variant="secondary" disabled={!name.trim() || !items.length} onClick={() => { if (window.confirm(t('coachSpace.weekNutrition.replaceConfirm'))) save('replace') }}>{t('coachSpace.weekNutrition.replaceTemplate')}</Button>
            <Button variant="ghost" className="text-danger" onClick={() => {
              if (window.confirm(t('coachSpace.weekNutrition.deleteConfirm'))) edit.mutate({ kind: 'delete', id }, { onSuccess: () => { setId(''); setName('') } })
            }}>{t('coachSpace.weekNutrition.deleteTemplate')}</Button>
          </>
        )}
        <FormError message={edit.isError ? errorMessage(edit.error) : null} />
        {saved && <p role="status" className="text-sm">{t('coachSpace.weekNutrition.templateSaved')}</p>}
      </fieldset>
    </details>
  )
}
