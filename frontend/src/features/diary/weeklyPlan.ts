import { addDays, formatDecimal, fromISODate } from '../../lib/format'
import type { Weekday } from '../coach/plansApi'
import type { WeeklyItem } from '../coach/weeklyNutrition'
import type { SavedMeal } from './api'
import { entryFromSavedItem, totals, type DayTotals, type SavedMealItem } from './model'
import { MEALS, type DiaryEntry, type MealKey } from './types'

/** A saved meal planned for a meal of a weekday; the plan is the same every week. */
export interface PlanSlot {
  weekday: Weekday
  meal: MealKey
  saved_meal_id: string
}

export function mondayOf(date: string): string {
  return addDays(date, -((fromISODate(date).getDay() + 6) % 7))
}

export function weekDates(monday: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i))
}

/** 0 = Monday ... 6 = Sunday, as on the server. */
export function weekdayOfDate(date: string): Weekday {
  return ((fromISODate(date).getDay() + 6) % 7) as Weekday
}

/** The meal planned there, if it still exists. */
export function plannedMeal(slots: PlanSlot[] | undefined, meals: SavedMeal[] | undefined, weekday: Weekday, meal: MealKey): SavedMeal | undefined {
  const slot = slots?.find((s) => s.weekday === weekday && s.meal === meal)
  return slot && meals?.find((m) => m.id === slot.saved_meal_id)
}

/** The entries a saved meal makes in the diary; its values are theirs, so a plan and the diary never differ. */
function entriesOf(meal: { items: SavedMealItem[] }): DiaryEntry[] {
  const now = new Date(0)
  return meal.items.flatMap((item, i) => entryFromSavedItem(item, String(i), '2000-01-03', 'snack', now)?.preview ?? [])
}

export const mealTotals = (meal: SavedMeal): DayTotals => totals(entriesOf(meal))

/** Everything planned for a day, added up as the diary adds up its entries. */
export function dayTotals(slots: PlanSlot[] | undefined, meals: SavedMeal[] | undefined, weekday: Weekday): DayTotals {
  return totals((slots ?? []).filter((s) => s.weekday === weekday)
    .flatMap((s) => { const meal = meals?.find((m) => m.id === s.saved_meal_id); return meal ? entriesOf(meal) : [] }))
}

/** Items whose food no longer exists: they carry no values and cannot be logged. */
export function unavailableItems(meal: SavedMeal): number {
  return meal.items.filter((item) => !(item.food && item.grams) && (item.kcal === null || !item.name)).length
}

/* ---------- The table: a row for each meal of the day ---------- */

/** Never fewer than three meals a day; at most as many as a day in the diary has. */
export const MIN_PLAN_ROWS = 3
const rowsKey = (ownerId: string) => `pomak.plan-rows.${ownerId}`

/** How many rows to show: every planned meal, and an empty row added on this device. */
export function planRows(ownerId: string, slots: PlanSlot[] | undefined, chosen: number | null): number {
  let kept = 0
  try { kept = Number(localStorage.getItem(rowsKey(ownerId))) || 0 } catch { /* private mode */ }
  const used = Math.max(0, ...(slots ?? []).map((s) => MEALS.indexOf(s.meal) + 1))
  return Math.min(MEALS.length, Math.max(MIN_PLAN_ROWS, used, chosen ?? kept))
}
export function savePlanRows(ownerId: string, count: number): void {
  try { localStorage.setItem(rowsKey(ownerId), String(count)) } catch { /* shown until the screen is left */ }
}

/** A day of the coach's weekly plan (one meal of it, or all), with its total. */
export function coachDay(items: WeeklyItem[], weekday: Weekday, meal?: MealKey): { foods: { name: string; amount: string }[]; totals: DayTotals } {
  const day = items.filter((item) => item.weekday === weekday && (!meal || item.meal === meal))
  return {
    foods: day.map((item) => ({ name: item.food?.name ?? '?', amount: item.portion_name || `${formatDecimal(Number(item.grams))}\u00a0g` })),
    totals: totals(entriesOf({ items: day })),
  }
}
