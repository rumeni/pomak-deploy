import type { MealPlanItem, MealPlanItemInput } from './mealPlanApi'
import type { ServerAccess } from './access'

export type WeeklyItem = MealPlanItem & { weekday: number; food_id: string }
export type WeeklyInput = MealPlanItemInput & { weekday: number }
export type WeeklyDraft = WeeklyInput & { name: string }
export type NutritionTemplate = { id: string; name: string; items: WeeklyItem[] }
export type CoachWeek = { allowed: boolean; assigned: boolean; updated_at: string | null; revision: string | null; items: WeeklyItem[]; access: ServerAccess }
export type AthleteWeek = { coach_name: string; connection_id: string; updated_at: string; items: WeeklyItem[] }

export function weeklyDraft(items: WeeklyItem[], unavailable: string): WeeklyDraft[] {
  return items.map(item => ({ weekday: item.weekday, meal: item.meal, food_id: item.food_id,
    grams: item.grams ?? '', portion_name: item.portion_name, name: item.food?.name ?? unavailable }))
}

export function weeklyInput(items: WeeklyDraft[]): WeeklyInput[] {
  return items.map(({ weekday, meal, food_id, grams, portion_name }) => ({ weekday, meal, food_id, grams: grams.replace(',', '.'), portion_name }))
}

export type TemplateAttempt = { id: string; signature: string }

/** Retry the same create with the same ID; a changed draft is a new operation. */
export function templateAttempt(previous: TemplateAttempt | null, body: { name: string; items: WeeklyInput[] }, newId: () => string): TemplateAttempt {
  const signature = JSON.stringify(body)
  return previous?.signature === signature ? previous : { id: newId(), signature }
}
