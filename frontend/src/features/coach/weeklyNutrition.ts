import type { MealPlanItem, MealPlanItemInput } from './mealPlanApi'
import type { Food } from '../nutrition/api'
import type { ServerAccess } from './access'

export type AlternativeInput = { food_id: string; grams: string }
export type Alternative = AlternativeInput & { food: Food | null }
export type AlternativeDraft = AlternativeInput & { name: string }
export type WeeklyItem = MealPlanItem & { weekday: number; food_id: string; alternatives?: Alternative[] }
export type WeeklyInput = MealPlanItemInput & { weekday: number; alternatives?: AlternativeInput[] }
export type WeeklyDraft = Omit<WeeklyInput, 'alternatives'> & { name: string; alternatives?: AlternativeDraft[] }
export type NutritionTemplate = { id: string; name: string; items: WeeklyItem[] }
export type CoachWeek = { allowed: boolean; assigned: boolean; updated_at: string | null; revision: string | null; items: WeeklyItem[]; access: ServerAccess }
export type AthleteWeek = { coach_name: string; connection_id: string; updated_at: string; items: WeeklyItem[] }

export function weeklyDraft(items: WeeklyItem[], unavailable: string): WeeklyDraft[] {
  return items.map(item => ({ weekday: item.weekday, meal: item.meal, food_id: item.food_id,
    grams: item.grams ?? '', portion_name: item.portion_name, name: item.food?.name ?? unavailable,
    alternatives: item.alternatives?.map(option => ({ food_id: option.food_id, grams: option.grams, name: option.food?.name ?? unavailable })) }))
}

export function weeklyInput(items: WeeklyDraft[]): WeeklyInput[] {
  return items.map(({ weekday, meal, food_id, grams, portion_name, alternatives }) => ({
    weekday, meal, food_id, grams: grams.replace(',', '.'), portion_name,
    ...(alternatives?.length ? { alternatives: alternatives.map(option => ({ food_id: option.food_id, grams: option.grams.replace(',', '.') })) } : {}),
  }))
}

export type TemplateAttempt = { id: string; signature: string }

/** Retry the same create with the same ID; a changed draft is a new operation. */
export function templateAttempt(previous: TemplateAttempt | null, body: { name: string; items: WeeklyInput[] }, newId: () => string): TemplateAttempt {
  const signature = JSON.stringify(body)
  return previous?.signature === signature ? previous : { id: newId(), signature }
}

/** Resolve exactly one option per row; no implicit fallback if an explicit choice is missing. */
export function selectedWeeklyItem(item: WeeklyItem, foodId: string | undefined): WeeklyItem | null {
  if (!foodId || foodId === item.food_id) return item.food ? item : null
  const option = item.alternatives?.find(candidate => candidate.food_id === foodId)
  if (!option?.food) return null
  return { ...item, food_id: option.food_id, food: option.food, grams: option.grams, portion_name: '' }
}
