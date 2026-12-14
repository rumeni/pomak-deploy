import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, Field, SelectField } from '../../components/ui'
import { parseDecimal } from '../../lib/format'
import { uuid } from '../../lib/uuid'
import type { FoodState } from '../nutrition/api'
import { FOOD_CATEGORIES } from '../nutrition/categories'
import { foodFormValue } from '../nutrition/foodFormValues'
import { kcalCheck } from '../nutrition/labelCheck'
import type { FoodBody } from './api'
import { foodCategoryName } from './changeText'
import { EditorShell } from './EditorShell'
import { FormError } from './formError'
import { ItemLoader, type Editor } from './ItemLoader'

const STATES: FoodState[] = ['raw', 'cooked', 'prepared', 'na']
const VALUES = ['kcal', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g'] as const

export function StudioFoodPage() {
  return <ItemLoader kind="food">{(editor) => <FoodForm editor={editor} />}</ItemLoader>
}

function FoodForm({ editor }: { editor: Editor<'food'> }) {
  const { t } = useTranslation()
  const { item } = editor
  const [text, setText] = useState({
    name: item?.name ?? '', name_en: item?.name_en ?? '', aliases: item?.aliases ?? '', category: item?.category ?? '',
    barcode: item?.barcode ?? '', state: item?.state ?? ('raw' as FoodState),
  })
  const [values, setValues] = useState(() => Object.fromEntries(VALUES.map((f) => [f, foodFormValue(item?.[f])])) as Record<typeof VALUES[number], string>)
  const [portions, setPortions] = useState(() => (item?.portions ?? []).map((p) => ({ ...p, grams: foodFormValue(p.grams), key: uuid() })))
  const set = (field: keyof typeof text, value: string) => setText((old) => ({ ...old, [field]: value }))
  const setPortion = (key: string, change: Partial<typeof portions[number]>) =>
    setPortions((list) => list.map((p) => (p.key === key ? { ...p, ...change } : p)))
  const check = kcalCheck(values)

  const toBody = (): FoodBody => {
    if (!text.name.trim()) throw new FormError(t('newFood.errors.nameRequired'))
    const number = (field: typeof VALUES[number]): string | null => {
      const input = values[field].trim()
      if (!input) return null
      const parsed = parseDecimal(input)
      if (parsed === null) throw new FormError(t('newFood.errors.invalidNumber', { field: t(`studio.field.${field}`), value: input }))
      return String(parsed)
    }
    const kcal = number('kcal')
    if (kcal === null) throw new FormError(t('newFood.errors.kcalRequired'))
    return {
      name: text.name.trim(), name_en: text.name_en.trim(), aliases: text.aliases.trim(), category: text.category, state: text.state,
      barcode: text.barcode.trim(), kcal, protein_g: number('protein_g'), carbs_g: number('carbs_g'), fat_g: number('fat_g'), fiber_g: number('fiber_g'),
      portions: portions.filter((p) => p.name.trim() || p.name_en.trim() || p.grams.trim()).map((p) => {
        const grams = parseDecimal(p.grams)
        if (!p.name.trim() || grams === null) throw new FormError(t('newFood.errors.portionIncomplete'))
        return { name: p.name.trim(), name_en: p.name_en.trim(), grams: String(grams) }
      }),
    }
  }

  return (
    <EditorShell editor={editor} title={item?.name ?? t('studio.newFood')} draftOf={[text, values, portions]} toBody={toBody}>
      <Field label={t('studio.field.name')} name="name" value={text.name} onChange={(e) => set('name', e.target.value)} maxLength={150} />
      <Field label={t('studio.field.name_en')} name="name_en" value={text.name_en} onChange={(e) => set('name_en', e.target.value)} maxLength={150} />
      <Field label={t('studio.field.aliases')} name="aliases" placeholder={t('studio.aliasesHint')} value={text.aliases} onChange={(e) => set('aliases', e.target.value)} maxLength={300} />
      <div className="grid grid-cols-2 gap-3">
        <SelectField label={t('studio.field.category')} name="category" value={text.category} onChange={(e) => set('category', e.target.value)}>
          {['', ...FOOD_CATEGORIES.map(([key]) => key)].map((key) => <option key={key} value={key}>{foodCategoryName(key)}</option>)}
        </SelectField>
        <SelectField label={t('studio.field.state')} name="state" value={text.state} onChange={(e) => set('state', e.target.value)}>
          {STATES.map((s) => <option key={s} value={s}>{t(`nutrition.state_${s}`)}</option>)}
        </SelectField>
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="font-semibold">{t('newFood.valuesPer100')}</legend>
        <p className="text-sm text-muted">{t('newFood.optionalHint')}</p>
        <div className="grid grid-cols-2 gap-3">
          {VALUES.map((field) => (
            <Field key={field} label={t(`studio.field.${field}`)} name={field} inputMode="decimal" value={values[field]} onChange={(e) => setValues((old) => ({ ...old, [field]: e.target.value }))} />
          ))}
        </div>
        {/* Only a warning: an expert's table may count energy differently. */}
        {check && !check.ok && <p role="status" className="rounded-xl bg-accent/15 px-3 py-2 text-sm">{t('studio.kcalMismatch', { expected: check.expected })}</p>}
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 font-semibold">{t('newFood.portions')}</legend>
        {portions.map((p) => (
          <div key={p.key} className="grid grid-cols-[1fr_6rem_2.75rem] items-end gap-2 rounded-2xl bg-card p-3 ring-1 ring-line/60">
            <Field label={t('newFood.portionName')} name={`portion-${p.key}`} value={p.name} onChange={(e) => setPortion(p.key, { name: e.target.value })} maxLength={80} />
            <Field label={t('newFood.portionGrams')} name={`portion-grams-${p.key}`} inputMode="decimal" value={p.grams} onChange={(e) => setPortion(p.key, { grams: e.target.value })} />
            <button type="button" aria-label={t('newFood.removePortion')} onClick={() => setPortions((list) => list.filter((x) => x.key !== p.key))} className="flex min-h-12 items-center justify-center rounded-xl text-muted active:bg-line">✕</button>
            <div className="col-span-3">
              <Field label={t('studio.portionEn')} name={`portion-en-${p.key}`} value={p.name_en} onChange={(e) => setPortion(p.key, { name_en: e.target.value })} maxLength={80} />
            </div>
          </div>
        ))}
        <Button type="button" variant="ghost" onClick={() => setPortions((list) => [...list, { key: uuid(), name: '', name_en: '', grams: '' }])}>{t('newFood.addPortion')}</Button>
      </fieldset>

      <Field label={t('newFood.barcode')} name="barcode" inputMode="numeric" value={text.barcode} onChange={(e) => set('barcode', e.target.value.replace(/\s/g, ''))} />
    </EditorShell>
  )
}
