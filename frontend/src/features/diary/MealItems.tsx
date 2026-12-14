import { useState, type Dispatch, type SetStateAction } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, Card } from '../../components/ui'
import { formatDecimal } from '../../lib/format'
import { uuid } from '../../lib/uuid'
import type { Alternative } from '../coach/weeklyNutrition'
import type { Food } from '../nutrition/api'
import { FoodSearch } from '../nutrition/FoodSearch'
import { MacroLine } from '../nutrition/MacroLine'
import { rowEntry, type MealRow } from './mealRows'
import { totals } from './model'

const amountClass = 'min-h-11 w-20 rounded-xl border border-line bg-surface px-2 text-right tabular-nums outline-none focus:border-brand focus:bg-card'

function RemoveButton({ name, onClick }: { name: string; onClick: () => void }) {
  const { t } = useTranslation()
  return <button type="button" aria-label={t('nutritionHub.removeItem', { name })} onClick={onClick} className="flex size-11 shrink-0 items-center justify-center rounded-xl text-muted active:bg-line">✕</button>
}

/** The foods of a meal with their amounts, and its calories as it is put together. */
export function MealItems({ rows, onChange, startPicking, withAlternatives = false }: {
  rows: MealRow[]
  onChange: Dispatch<SetStateAction<MealRow[]>>
  /** A new meal opens with the search for its first food. */
  startPicking: boolean
  /** A coach can offer up to three foods in place of one ("ili"). */
  withAlternatives?: boolean
}) {
  const { t } = useTranslation()
  const [picking, setPicking] = useState(startPicking)
  const [replacing, setReplacing] = useState<string | null>(null)
  const sum = totals(rows.flatMap((row) => rowEntry(row) ?? []))
  const change = (key: string, next: (row: MealRow) => MealRow) => onChange((list) => list.map((row) => (row.key === key ? next(row) : row)))
  const changeOptions = (key: string, next: (options: Alternative[]) => Alternative[]) =>
    change(key, (row) => ({ ...row, item: { ...row.item, alternatives: next(row.item.alternatives ?? []) } }))

  const addFood = (food: Food) => {
    const portion = food.portions[0]
    onChange((list) => [...list, {
      key: uuid(), grams: portion ? formatDecimal(Number(portion.grams)) : '100',
      item: { food, grams: null, portion_name: portion?.name ?? '', name: '', kcal: null, protein_g: null, carbs_g: null, fat_g: null, fiber_g: null },
    }])
    setPicking(false)
  }

  return (
    <>
      <Card className="!p-4">
        <p className="text-sm font-medium text-muted">{t('nutritionHub.mealTotal')}</p>
        <p aria-live="polite" className="dashboard-metric tabular-nums">{sum.kcal} <span className="text-base font-medium text-muted">{t('nutrition.kcal')}</span></p>
        <p className="text-sm text-muted"><MacroLine protein={sum.protein.value} carbs={sum.carbs.value} fat={sum.fat.value} /></p>
      </Card>

      {rows.length > 0 && (
        <ul className="flex flex-col rounded-2xl bg-card shadow-sm ring-1 ring-line/60">
          {rows.map((row) => {
            const { item } = row
            const label = item.food?.name ?? (item.name || t('nutritionHub.goneFood'))
            const kcal = rowEntry(row)?.kcal
            const options = item.alternatives ?? []
            return (
              <li key={row.key} className="border-b border-line py-2 pl-4 pr-1 last:border-0">
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{label}</span>
                    <span className="block truncate text-xs text-muted tabular-nums">{kcal ? `${Math.round(Number(kcal))} ${t('nutrition.kcal')}` : '–'}{item.portion_name && ` · ${item.portion_name}`}</span>
                  </span>
                  {(item.food || (item.name && item.grams)) && (
                    <>
                      <input
                        value={row.grams} inputMode="decimal" aria-label={`${t('nutrition.amount')}: ${label}`} className={amountClass}
                        onChange={(e) => change(row.key, (r) => ({ ...r, grams: e.target.value, item: { ...r.item, portion_name: '' } }))}
                      />
                      <span className="text-sm text-muted">g</span>
                    </>
                  )}
                  <RemoveButton name={label} onClick={() => onChange((list) => list.filter((r) => r.key !== row.key))} />
                </div>
                {withAlternatives && item.food && !item.food.is_custom && (
                  <>
                    {options.map((option) => {
                      const name = option.food?.name ?? t('nutritionHub.goneFood')
                      return (
                        <div key={option.food_id} className="mt-1 flex items-center gap-2 pl-3 text-sm">
                          <span className="min-w-0 flex-1 truncate">{t('coachSpace.weekNutrition.or')} {name}</span>
                          <input
                            value={option.grams} inputMode="decimal" aria-label={`${t('nutrition.amount')}: ${name}`} className={amountClass}
                            onChange={(e) => changeOptions(row.key, (list) => list.map((o) => (o.food_id === option.food_id ? { ...o, grams: e.target.value } : o)))}
                          />
                          <span className="text-muted">g</span>
                          <RemoveButton name={name} onClick={() => changeOptions(row.key, (list) => list.filter((o) => o.food_id !== option.food_id))} />
                        </div>
                      )
                    })}
                    {replacing === row.key ? (
                      <div className="mt-1 pr-3">
                        <FoodSearch
                          withRecipes sharedExcept={[item.food.id, ...options.map((o) => o.food_id)]} onClose={() => setReplacing(null)}
                          onPick={(food) => { changeOptions(row.key, (list) => [...list, { food_id: food.id, food, grams: row.grams }]); setReplacing(null) }}
                        />
                      </div>
                    ) : options.length < 3 && (
                      <button type="button" onClick={() => setReplacing(row.key)} className="min-h-11 pl-3 text-sm font-semibold text-brand-dark">{t('coachSpace.weekNutrition.addAlternative')}</button>
                    )}
                  </>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {picking
        ? <FoodSearch withRecipes onPick={addFood} onClose={() => setPicking(false)} />
        : <Button type="button" variant="secondary" onClick={() => setPicking(true)}>+ {t('nutritionHub.addFood')}</Button>}
    </>
  )
}
