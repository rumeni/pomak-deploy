import type { Food } from '../nutrition/api'
import type { AthleteWeek, WeeklyItem } from '../coach/weeklyNutrition'
import { selectedWeeklyItem } from '../coach/weeklyNutrition'
import type { SavedMeal } from './api'
import type { SavedMealItem } from './model'
import type { PlannedMeal } from './weeklyPlan'

export type GroceryRow = { id: string; name: string; state: Food['state']; recipe: boolean; grams: number }
export type GroceryList = { rows: GroceryRow[]; omitted: number }

function aggregate(items: (SavedMealItem | null)[], missing = 0): GroceryList {
  const grouped = new Map<string, GroceryRow>()
  let omitted = missing
  for (const item of items) {
    const food = item?.food
    const grams = Number(item?.grams)
    if (!food || !Number.isFinite(grams) || grams < 0.1 || grams > 5000) {
      omitted++
      continue
    }
    // Integer tenths avoid accumulating floating point error across repeated meals.
    const quantity = Math.round(grams * 10)
    const existing = grouped.get(food.id)
    if (existing) existing.grams += quantity
    else grouped.set(food.id, { id: food.id, name: food.name, state: food.state, recipe: food.source === 'recipe', grams: quantity })
  }
  return { rows: [...grouped.values()].map(row => ({ ...row, grams: row.grams / 10 })), omitted }
}

export function personalGroceries(slots: PlannedMeal[], meals: SavedMeal[]): GroceryList {
  const byId = new Map(meals.map(meal => [meal.id, meal]))
  const items: SavedMealItem[] = []
  let missing = 0
  for (const slot of slots) {
    const meal = byId.get(slot.saved_meal_id)
    if (!meal?.items.length) { missing++; continue }
    items.push(...meal.items)
  }
  return aggregate(items, missing)
}

/** One option per prescription. Never sum all alternatives or merge the two plans. */
export function coachGroceries(items: WeeklyItem[], choices: Record<string, string>): GroceryList {
  return aggregate(items.map((item, index) => selectedWeeklyItem(item, choices[String(index)])))
}

/** Choices cannot carry over to a different assignment revision or collaboration. */
export function groceryChoiceScope(week: AthleteWeek): string {
  return JSON.stringify([week.connection_id, week.updated_at])
}

/** A new required quantity must be checked again, even if the food ID is unchanged. */
export function groceryCheckKey(row: GroceryRow): string {
  return JSON.stringify([row.id, row.grams])
}

/** Successful cached data remains usable during background refresh; errors and initial loads are hidden. */
export function groceryReady(...queries: { isSuccess: boolean; isError: boolean }[]): boolean {
  return queries.every(query => query.isSuccess && !query.isError)
}
