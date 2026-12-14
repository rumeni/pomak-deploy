import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate, useParams } from 'react-router-dom'

import { Button, Card, Field, FormError, LoadingScreen, ScreenHeader } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { useAskBeforeBack, useCloseOnBack, useReturnTo } from '../../lib/backNavigation'
import { formatDecimal, parseDecimal } from '../../lib/format'
import { useUnsavedWarning } from '../../lib/useUnsavedWarning'
import { uuid } from '../../lib/uuid'
import type { Food } from '../nutrition/api'
import { FoodSearch } from '../nutrition/FoodSearch'
import { MacroLine } from '../nutrition/MacroLine'
import { useSavedMeals, useSaveMeal, type SavedMeal } from './api'
import { entryFromSavedItem, totals, validDiaryGrams, type SavedMealItem } from './model'
import { MAX_SAVED_MEAL_ITEMS, MAX_SAVED_MEAL_NAME_LENGTH } from './savedMealValidation'

interface Row {
  key: string
  item: SavedMealItem
  /** As typed, for a food; a manual item keeps its own values. */
  grams: string
}

/** A new meal of one's own (/ishrana/obroci/novi) or an edit of one, with its calories as it is put together. */
export function SavedMealPage() {
  const { t } = useTranslation()
  const { id } = useParams()
  const navigate = useNavigate()
  const meals = useSavedMeals()
  if (meals.isLoading) return <LoadingScreen />
  if (!id) return <MealForm number={nextNumber(meals.data ?? [], (number) => t('nutritionHub.mealNumber', { number }))} />
  const meal = meals.data?.find((m) => m.id === id)
  if (!meal) {
    return (
      <>
        <ScreenHeader title={t('nutritionHub.editMeal')} onBack={() => navigate(-1)} />
        <p className="p-6 text-center text-danger">{t(meals.isError ? 'diary.savedMealsOffline' : 'nutritionHub.mealNotFound')}</p>
      </>
    )
  }
  // Opened once: a refresh in the background must not replace a half-finished edit.
  return <MealForm key={meal.id} meal={meal} />
}

/** The first number after the meals there are that no meal is called by. */
function nextNumber(meals: SavedMeal[], nameOf: (number: number) => string): number {
  let number = meals.length + 1
  while (meals.some((m) => m.name === nameOf(number))) number++
  return number
}

function MealForm({ meal, number = 1 }: { meal?: SavedMeal; number?: number }) {
  const { t } = useTranslation()
  // Saved under its number when no name is given.
  const [defaultName] = useState(() => meal?.name ?? t('nutritionHub.mealNumber', { number }))
  const navigate = useNavigate()
  const goBackTo = useReturnTo()
  const from = (useLocation().state as { from?: string } | null)?.from
  const returnTo = from?.startsWith('/ishrana/') ? from : '/ishrana/obroci'
  const save = useSaveMeal(!meal)
  const [id] = useState(() => meal?.id ?? uuid())
  const [revision] = useState(meal?.updated_at)
  const [name, setName] = useState(meal?.name ?? '')
  const [rows, setRows] = useState<Row[]>(() => (meal?.items ?? []).map((item) => ({ key: uuid(), item, grams: item.grams ? formatDecimal(Number(item.grams)) : '' })))
  const [picking, setPicking] = useState(!meal)
  const [error, setError] = useState<string | null>(null)
  const fingerprint = JSON.stringify([name, rows])
  const [initial] = useState(fingerprint)
  const dirty = fingerprint !== initial
  const confirmLeave = useUnsavedWarning(dirty)
  const allowLeaving = useAskBeforeBack(dirty, t('common.leaveUnsaved'))
  const leave = () => confirmLeave(() => { allowLeaving(); navigate(-1) })
  useCloseOnBack(leave, dirty)

  /** The row as it would be saved; null while its amount is not a valid number or its food is gone. */
  const itemOf = (row: Row): SavedMealItem | null => {
    if (!row.item.food) return row.item.name && row.item.kcal !== null ? row.item : null
    const grams = parseDecimal(row.grams)
    return validDiaryGrams(grams) ? { ...row.item, grams: String(grams) } : null
  }
  const entry = (item: SavedMealItem | null) => item && entryFromSavedItem(item, 'x', '2000-01-03', 'snack', new Date(0))?.preview
  const sum = totals(rows.flatMap((row) => entry(itemOf(row)) ?? []))

  const addFood = (food: Food) => {
    const portion = food.portions[0]
    setRows((list) => [...list, {
      key: uuid(), grams: portion ? formatDecimal(Number(portion.grams)) : '100',
      item: { food, grams: null, portion_name: portion?.name ?? '', name: '', kcal: null, protein_g: null, carbs_g: null, fat_g: null, fiber_g: null },
    }])
    setPicking(false)
  }

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (save.isPending) return
    setError(null)
    if (!rows.length) return setError(t('nutritionHub.errors.empty'))
    if (rows.length > MAX_SAVED_MEAL_ITEMS) return setError(t('diary.savedMealTooManyItems', { max: MAX_SAVED_MEAL_ITEMS }))
    const bad = rows.find((row) => !itemOf(row))
    if (bad) return setError(bad.item.food ? t('nutritionHub.errors.grams', { name: bad.item.food.name }) : t('nutritionHub.foodGone'))
    const items = rows.map((row): Record<string, string | null> => {
      const item = itemOf(row)!
      return item.food
        ? { food_id: item.food.id, grams: item.grams, portion_name: item.portion_name }
        : { name: item.name, kcal: item.kcal, protein_g: item.protein_g, carbs_g: item.carbs_g, fat_g: item.fat_g, fiber_g: item.fiber_g }
    })
    save.mutate({ id, name: name.trim() || defaultName, items, ...(revision ? { revision } : {}) }, {
      onSuccess: (saved) => { allowLeaving(); goBackTo(returnTo, meal ? null : { createdMealId: saved.id }) },
    })
  }

  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={name.trim() || defaultName} onBack={leave} />
      <form className="mx-auto flex max-w-xl flex-col gap-4 p-4" onSubmit={onSubmit} noValidate>
        <Field label={`${t('nutritionHub.mealName')} (${t('common.optional')})`} name="name" placeholder={defaultName} maxLength={MAX_SAVED_MEAL_NAME_LENGTH} value={name} onChange={(e) => setName(e.target.value)} />
        <Card className="!p-4">
          <p className="text-sm font-medium text-muted">{t('nutritionHub.mealTotal')}</p>
          <p aria-live="polite" className="dashboard-metric tabular-nums">{sum.kcal} <span className="text-base font-medium text-muted">{t('nutrition.kcal')}</span></p>
          <p className="text-sm text-muted"><MacroLine protein={sum.protein.value} carbs={sum.carbs.value} fat={sum.fat.value} /></p>
        </Card>

        {rows.length > 0 && (
          <ul className="flex flex-col rounded-2xl bg-card shadow-sm ring-1 ring-line/60">
            {rows.map((row) => {
              const label = row.item.food?.name ?? (row.item.name || t('nutritionHub.goneFood'))
              const kcal = entry(itemOf(row))?.kcal
              return (
                <li key={row.key} className="flex items-center gap-2 border-b border-line py-2 pl-4 pr-1 last:border-0">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{label}</span>
                    <span className="block truncate text-xs text-muted tabular-nums">{kcal ? `${Math.round(Number(kcal))} ${t('nutrition.kcal')}` : '–'}{row.item.portion_name && ` · ${row.item.portion_name}`}</span>
                  </span>
                  {row.item.food && (
                    <>
                      <input
                        value={row.grams} inputMode="decimal" aria-label={`${t('nutrition.amount')}: ${label}`}
                        onChange={(e) => setRows((list) => list.map((r) => (r.key === row.key ? { ...r, grams: e.target.value, item: { ...r.item, portion_name: '' } } : r)))}
                        className="min-h-11 w-20 rounded-xl border border-line bg-surface px-2 text-right tabular-nums outline-none focus:border-brand focus:bg-card"
                      />
                      <span className="text-sm text-muted">g</span>
                    </>
                  )}
                  <button type="button" aria-label={t('nutritionHub.removeItem', { name: label })} onClick={() => setRows((list) => list.filter((r) => r.key !== row.key))} className="flex size-11 shrink-0 items-center justify-center rounded-xl text-muted active:bg-line">✕</button>
                </li>
              )
            })}
          </ul>
        )}
        {picking
          ? <FoodSearch withRecipes onPick={addFood} onClose={() => setPicking(false)} />
          : <Button type="button" variant="secondary" onClick={() => setPicking(true)}>+ {t('nutritionHub.addFood')}</Button>}
        <FormError message={error ?? (save.isError ? errorMessage(save.error) : null)} />
        <Button type="submit" disabled={save.isPending}>{t(save.isPending ? 'common.saving' : 'common.save')}</Button>
      </form>
    </div>
  )
}
