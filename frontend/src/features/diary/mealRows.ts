import { useTranslation } from 'react-i18next'

import { formatDecimal, parseDecimal } from '../../lib/format'
import { uuid } from '../../lib/uuid'
import type { Alternative } from '../coach/weeklyNutrition'
import type { SavedMeal } from './api'
import { entryFromSavedItem, validDiaryGrams, type SavedMealItem } from './model'
import { MAX_SAVED_MEAL_ITEMS } from './savedMealValidation'

export type RowItem = SavedMealItem & { alternatives?: Alternative[] }

/** A food of a meal while the meal is being edited. */
export interface MealRow {
  key: string
  item: RowItem
  /** As typed; an item without an amount keeps its own values. */
  grams: string
}

const typed = (grams: string | null) => (grams ? formatDecimal(Number(grams)) : '')

export const rowsOf = (items: RowItem[]): MealRow[] => items.map((item) => ({
  key: uuid(), grams: typed(item.grams),
  item: item.alternatives ? { ...item, alternatives: item.alternatives.map((o) => ({ ...o, grams: typed(o.grams) })) } : item,
}))

/** The row as it would be saved; null while an amount is not a valid number or its food is gone. */
export function rowItem({ item, grams: text }: MealRow): RowItem | null {
  const grams = parseDecimal(text)
  if (item.food) {
    if (!validDiaryGrams(grams)) return null
    if (!item.alternatives) return { ...item, grams: String(grams) }
    const alternatives = item.alternatives.map((o) => ({ ...o, grams: String(parseDecimal(o.grams)) }))
    if (alternatives.some((o) => !validDiaryGrams(Number(o.grams)) || Number(o.grams) < 1)) return null
    return { ...item, grams: String(grams), alternatives }
  }
  if (!item.name || item.kcal === null) return null
  if (!item.grams) return item
  if (!validDiaryGrams(grams)) return null
  // Values that were written down for an amount follow the amount.
  const share = (value: string | null, decimals: number) => (value === null ? null : (Number(value) * grams / Number(item.grams)).toFixed(decimals))
  return {
    ...item, grams: String(grams), kcal: share(item.kcal, 1), protein_g: share(item.protein_g, 2),
    carbs_g: share(item.carbs_g, 2), fat_g: share(item.fat_g, 2), fiber_g: share(item.fiber_g, 2),
  }
}

/** What the row would be in the diary. */
export function rowEntry(row: MealRow) {
  const item = rowItem(row)
  return item && entryFromSavedItem(item, 'x', '2000-01-03', 'snack', new Date(0))?.preview
}

/** Why a meal cannot be saved as it is, or null. */
export function useRowsIssue(): (rows: MealRow[]) => string | null {
  const { t } = useTranslation()
  return (rows) => {
    if (!rows.length) return t('nutritionHub.errors.empty')
    if (rows.length > MAX_SAVED_MEAL_ITEMS) return t('diary.savedMealTooManyItems', { max: MAX_SAVED_MEAL_ITEMS })
    const bad = rows.find((row) => !rowItem(row))
    if (!bad) return null
    const name = bad.item.food?.name ?? bad.item.name
    return name ? t('nutritionHub.errors.grams', { name }) : t('nutritionHub.foodGone')
  }
}

/** Valid rows as the items of a saved meal. */
export function savedMealItems(rows: MealRow[]): Record<string, string | null>[] {
  return rows.map((row): Record<string, string | null> => {
    const item = rowItem(row)!
    return item.food
      ? { food_id: item.food.id, grams: item.grams, portion_name: item.portion_name }
      : { name: item.name, kcal: item.kcal, protein_g: item.protein_g, carbs_g: item.carbs_g, fat_g: item.fat_g, fiber_g: item.fiber_g }
  })
}

/** The first number after the meals there are that no meal is called by. */
export function nextMealNumber(meals: SavedMeal[], nameOf: (number: number) => string): number {
  let number = meals.length + 1
  while (meals.some((m) => m.name === nameOf(number))) number++
  return number
}
