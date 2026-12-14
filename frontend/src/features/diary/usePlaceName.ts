import { useTranslation } from 'react-i18next'

import type { Weekday } from '../coach/plansApi'
import { MEALS, type MealKey } from './types'

/** A field of the weekly table in words: "Sreda · Obrok 2". */
export function usePlaceName() {
  const { t } = useTranslation()
  return (weekday: Weekday, meal: MealKey) => `${t(`mySchedule.dayAria.${weekday}`)} · ${t('nutritionHub.mealNumber', { number: MEALS.indexOf(meal) + 1 })}`
}
