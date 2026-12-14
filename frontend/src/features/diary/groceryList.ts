import type { Food } from '../nutrition/api'
import type { AthleteWeek, WeeklyItem } from '../coach/weeklyNutrition'
import { selectedWeeklyItem } from '../coach/weeklyNutrition'
import type { SavedMeal } from './api'
import type { SavedMealItem } from './model'
import type { PlanSlot } from './weeklyPlan'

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

export function personalGroceries(slots: PlanSlot[], meals: SavedMeal[]): GroceryList {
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

/** Bought amounts in grams by food. More needed than was bought: the food is on the list again. */
export type Bought = Record<string, number>
export const isBought = (bought: Bought, row: Pick<GroceryRow, 'id' | 'grams'>): boolean => (bought[row.id] ?? 0) >= row.grams

export const alphabetical = (rows: GroceryRow[], language: string): GroceryRow[] =>
  [...rows].sort((a, b) => a.name.localeCompare(b.name, language) || a.id.localeCompare(b.id))

/** What is already bought this week, kept on the device; next week starts empty. */
export function loadBought(key: string): Bought {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? '{}')
    return value && typeof value === 'object' ? value as Bought : {}
  } catch { return {} }
}
export function saveBought(key: string, prefix: string, monday: string, bought: Bought): void {
  try {
    for (const old of Object.keys(localStorage)) if (old.startsWith(prefix) && !old.startsWith(prefix + monday)) localStorage.removeItem(old)
    localStorage.setItem(key, JSON.stringify(bought))
  } catch { /* private mode: the ticks last while the screen is open */ }
}

export const groceryAmount = (grams: number, format: (value: number) => string): string =>
  (grams >= 1000 && Math.round(grams * 10) % 100 === 0 ? `${format(grams / 1000)} kg` : `${format(grams)} g`)
