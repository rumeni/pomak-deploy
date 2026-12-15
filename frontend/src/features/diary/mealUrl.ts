import type { MealKey } from './types'

/** One meal of a day: what was eaten, and adding to it. */
export const mealUrl = (date: string, meal: MealKey) => `/ishrana/obrok?datum=${date}&obrok=${meal}`
