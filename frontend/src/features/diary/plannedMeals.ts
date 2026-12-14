import { useSavedMeals, useWeekPlan } from './api'
import { useCoachPlan } from './coachPlan'
import type { MealKey } from './types'
import { planItems, plannedMeal, weekdayOfDate } from './weeklyPlan'

/** Which meals the plan in force (the coach's, or else one's own) has for a date. */
export function usePlannedMeals(date: string): MealKey[] {
  const coach = useCoachPlan().data?.plan
  const own = useWeekPlan()
  const meals = useSavedMeals()
  const weekday = weekdayOfDate(date)
  if (coach) return planItems(coach.items, weekday).map((item) => item.meal)
  return (own.data ?? []).filter((slot) => plannedMeal([slot], meals.data, weekday, slot.meal)).map((slot) => slot.meal)
}
