import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, Field, SelectField } from '../../components/ui'
import { uuid } from '../../lib/uuid'
import { FOCUSES, JOINTS } from '../training/focuses'
import { EQUIPMENT, MEASUREMENTS, MUSCLES } from '../training/labels'
import type { Muscle } from '../training/api'
import type { ExerciseBody, StudioCategory } from './api'
import { EditorShell } from './EditorShell'
import { FormError } from './formError'
import { ItemLoader, type Editor } from './ItemLoader'

const FOCUS_MUSCLES = MUSCLES.filter((m) => FOCUSES[m])

export function StudioExercisePage() {
  return <ItemLoader kind="exercise">{(editor) => <ExerciseForm editor={editor} />}</ItemLoader>
}

function ExerciseForm({ editor }: { editor: Editor<'exercise'> }) {
  const { t } = useTranslation()
  const { item } = editor
  const [form, setForm] = useState<Omit<ExerciseBody, 'categories'>>(() => ({
    name: item?.name ?? '', name_en: item?.name_en ?? '', aliases: item?.aliases ?? '', muscle: item?.muscle ?? 'chest',
    equipment: item?.equipment ?? 'machine', measurement: item?.measurement ?? 'weight_reps', load_mode: item?.load_mode ?? 'total',
    unilateral: item?.unilateral ?? false, instructions: item?.instructions ?? '', instructions_en: item?.instructions_en ?? '',
  }))
  const [categories, setCategories] = useState(() => (item?.categories ?? []).map((c) => ({ ...c, key: uuid() })))
  const set = <F extends keyof typeof form>(field: F, value: typeof form[F]) => setForm((old) => ({ ...old, [field]: value }))
  const setCategory = (key: string, change: Partial<StudioCategory>) =>
    setCategories((list) => list.map((c) => (c.key === key ? { ...c, ...change } : c)))
  const addCategory = () => {
    const muscle: Muscle = FOCUSES[form.muscle] ? form.muscle : 'chest'
    setCategories((list) => [...list, { key: uuid(), muscle, focus: FOCUSES[muscle]![0], joint: 'compound' }])
  }
  const locked = !!item?.recording_locked
  // The same rules as for an athlete's own exercise (ExercisePicker).
  const perSide = form.load_mode === 'per_side' || form.equipment === 'dumbbell' || form.equipment === 'kettlebell'
  const usedIn = item?.used_in ?? []

  const toBody = (): ExerciseBody => {
    if (!form.name.trim()) throw new FormError(t('studio.nameRequired'))
    return {
      ...form, name: form.name.trim(), name_en: form.name_en.trim(), aliases: form.aliases.trim(),
      instructions: form.instructions.trim(), instructions_en: form.instructions_en.trim(),
      categories: categories.map(({ muscle, focus, joint }) => ({ muscle, focus, joint })),
    }
  }

  return (
    <EditorShell
      editor={editor} title={item?.name ?? t('studio.newExercise')} draftOf={[form, categories]} toBody={toBody}
      archiveBlocked={usedIn.length ? t('studio.usedIn', { names: usedIn.join(', ') }) : undefined}
    >
      <Field label={t('studio.field.name')} name="name" value={form.name} onChange={(e) => set('name', e.target.value)} maxLength={120} />
      <Field label={t('studio.field.name_en')} name="name_en" value={form.name_en} onChange={(e) => set('name_en', e.target.value)} maxLength={120} />
      <Field label={t('studio.field.aliases')} name="aliases" placeholder={t('studio.aliasesHint')} value={form.aliases} onChange={(e) => set('aliases', e.target.value)} maxLength={300} />
      <div className="grid grid-cols-2 gap-3">
        <SelectField label={t('studio.field.muscle')} name="muscle" value={form.muscle} onChange={(e) => set('muscle', e.target.value as Muscle)}>
          {MUSCLES.map((m) => <option key={m} value={m}>{t(`muscle.${m}`)}</option>)}
        </SelectField>
        <SelectField label={t('studio.field.equipment')} name="equipment" value={form.equipment} onChange={(e) => set('equipment', e.target.value as ExerciseBody['equipment'])}>
          {EQUIPMENT.map((m) => <option key={m} value={m}>{t(`equipment.${m}`)}</option>)}
        </SelectField>
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="font-semibold">{t('studio.field.categories')}</legend>
        <p className="text-sm text-muted">{t('studio.categoriesHint')}</p>
        {categories.map((c) => (
          <div key={c.key} className="grid grid-cols-[1fr_1fr_2.75rem] items-end gap-2 rounded-2xl bg-card p-3 ring-1 ring-line/60">
            <SelectField label={t('studio.field.muscle')} name={`cm-${c.key}`} value={c.muscle} onChange={(e) => { const muscle = e.target.value as Muscle; setCategory(c.key, { muscle, focus: FOCUSES[muscle]![0] }) }}>
              {FOCUS_MUSCLES.map((m) => <option key={m} value={m}>{t(`muscle.${m}`)}</option>)}
            </SelectField>
            <SelectField label={t('studio.focus')} name={`cf-${c.key}`} value={c.focus} onChange={(e) => setCategory(c.key, { focus: e.target.value })}>
              {FOCUSES[c.muscle]!.map((f) => <option key={f} value={f}>{t(`kalExercises.${f}`)}</option>)}
            </SelectField>
            <button type="button" aria-label={t('studio.removeCategory')} onClick={() => setCategories((list) => list.filter((x) => x.key !== c.key))} className="flex min-h-12 items-center justify-center rounded-xl text-muted active:bg-line">✕</button>
            <div className="col-span-2">
              <SelectField label={t('kalExercises.joint')} name={`cj-${c.key}`} value={c.joint} onChange={(e) => setCategory(c.key, { joint: e.target.value })}>
                {JOINTS.map((j) => <option key={j} value={j}>{t(`kalExercises.${j}`)}</option>)}
              </SelectField>
            </div>
          </div>
        ))}
        <Button type="button" variant="ghost" onClick={addCategory}>{t('studio.addCategory')}</Button>
      </fieldset>

      <fieldset className="flex flex-col gap-3" disabled={locked}>
        <legend className="font-semibold">{t('studio.recording')}</legend>
        {locked && <p className="text-sm text-muted">{t('studio.recordingLocked')}</p>}
        <SelectField label={t('studio.field.measurement')} name="measurement" value={form.measurement} onChange={(e) => set('measurement', e.target.value as ExerciseBody['measurement'])}>
          {MEASUREMENTS.map((m) => <option key={m} value={m}>{t(`measurement.${m}`)}</option>)}
        </SelectField>
        {perSide && (
          <SelectField label={t('studio.field.load_mode')} name="load_mode" value={form.load_mode} onChange={(e) => set('load_mode', e.target.value as ExerciseBody['load_mode'])}>
            <option value="per_side">{t('newExercise.perSide')}</option>
            <option value="total">{t('newExercise.total')}</option>
          </SelectField>
        )}
        <label className="flex min-h-12 items-start gap-3 rounded-xl bg-card px-3 py-2 ring-1 ring-line/70">
          <input type="checkbox" checked={form.unilateral} onChange={(e) => set('unilateral', e.target.checked)} className="mt-1 size-5 shrink-0 accent-brand" />
          <span>
            <span className="block font-semibold">{t('newExercise.unilateral')}</span>
            <span className="block text-sm text-muted">{t('newExercise.unilateralHint')}</span>
          </span>
        </label>
      </fieldset>

      <TextArea label={t('studio.field.instructions')} hint={t('studio.instructionsHint')} name="instructions" value={form.instructions} onChange={(value) => set('instructions', value)} />
      <TextArea label={t('studio.field.instructions_en')} name="instructions_en" value={form.instructions_en} onChange={(value) => set('instructions_en', value)} />
    </EditorShell>
  )
}

function TextArea({ label, hint, name, value, onChange }: { label: string; hint?: ReactNode; name: string; value: string; onChange: (value: string) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={name} className="text-sm font-medium">{label}</label>
      {hint && <p className="text-sm text-muted">{hint}</p>}
      <textarea id={name} name={name} rows={6} maxLength={5000} value={value} onChange={(e) => onChange(e.target.value)} className="app-input w-full rounded-2xl border border-line bg-card px-4 py-3 text-base outline-none focus:border-brand" />
    </div>
  )
}
