import type { Food } from '../nutrition/api'
import type { SavedMeal } from '../diary/api'
import { entryFromSavedItem, type SavedMealItem } from '../diary/model'
import type { MealKey } from '../diary/types'
import type { ServerAccess } from './access'
import type { Weekday } from './plansApi'

export type Alternative = { food_id: string; grams: string; food: Food | null }
/** A food of a planned meal. Without `food` but with a `name`: the coach's own, sent with its values. */
export type WeeklyItem = SavedMealItem & { weekday: number; meal: MealKey; meal_name?: string; food_id?: string | null; alternatives?: Alternative[] }
export type WeeklyInput = Record<string, unknown>
export type NutritionTemplate = { id: string; name: string; items: WeeklyItem[] }
/** The plan of a client as his coach sees it. */
export type ClientPlan = { allowed: boolean; assigned: boolean; updated_at: string | null; revision: string | null; items: WeeklyItem[]; access: ServerAccess }

const oneDecimal = (grams: string | null) => (grams === null ? null : String(Math.round(Number(grams) * 10) / 10))

/** A meal of the coach's own put in a field of the plan. */
export function plannedItems(meal: Pick<SavedMeal, 'name' | 'items'>, weekday: Weekday, key: MealKey): WeeklyItem[] {
  return meal.items.map((item) => ({ ...item, weekday, meal: key, meal_name: meal.name, food_id: item.food?.id ?? null }))
}

/** Nothing can be sent for it: its food no longer exists. */
export const isGone = (item: SavedMealItem) => !item.food && (!item.name || item.kcal === null)

/** What is sent. The client cannot look up the coach's own foods and recipes, so those go with their values. */
export function weeklyInput(items: WeeklyItem[]): WeeklyInput[] {
  return items.map((item) => {
    const place = { weekday: item.weekday, meal: item.meal, portion_name: item.portion_name, ...(item.meal_name ? { meal_name: item.meal_name } : {}) }
    const grams = oneDecimal(item.grams)
    if ((item.food && !item.food.is_custom) || isGone(item)) {
      return {
        ...place, food_id: item.food?.id ?? item.food_id, grams,
        ...(item.alternatives?.length ? { alternatives: item.alternatives.map((o) => ({ food_id: o.food_id, grams: oneDecimal(o.grams) })) } : {}),
      }
    }
    const values = entryFromSavedItem(item, 'x', '2000-01-03', 'snack', new Date(0))!.preview
    return {
      ...place, name: item.food?.name ?? item.name, grams, kcal: values.kcal,
      protein_g: values.protein_g, carbs_g: values.carbs_g, fat_g: values.fat_g, fiber_g: values.fiber_g,
    }
  })
}

export type Attempt = { id: string; signature: string }

/** Retry the same request with the same ID; a changed one is a new operation. */
export function sameAttempt(previous: Attempt | null, body: unknown, newId: () => string): Attempt {
  const signature = JSON.stringify(body)
  return previous?.signature === signature ? previous : { id: newId(), signature }
}

/** Resolve exactly one option per row; no implicit fallback if an explicit choice is missing. */
export function selectedWeeklyItem(item: WeeklyItem, foodId: string | undefined): WeeklyItem | null {
  if (!foodId || foodId === item.food_id) return isGone(item) ? null : item
  const option = item.alternatives?.find(candidate => candidate.food_id === foodId)
  if (!option?.food) return null
  return { ...item, food_id: option.food_id, food: option.food, grams: option.grams, portion_name: '' }
}
