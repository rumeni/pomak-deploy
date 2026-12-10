import { addDays, fromISODate } from '../../lib/format'
import type { MealKey } from './types'

export interface PlannedMeal {
  date: string
  meal: MealKey
  saved_meal_id: string
}

export function mondayOf(date: string): string {
  return addDays(date, -((fromISODate(date).getDay() + 6) % 7))
}

export function weekDates(monday: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i))
}

export function plannedMealFor(slots: PlannedMeal[], date: string, meal: MealKey): PlannedMeal | undefined {
  return slots.find((slot) => slot.date === date && slot.meal === meal)
}
