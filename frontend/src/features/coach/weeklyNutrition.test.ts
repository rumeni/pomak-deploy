import { describe, expect, it } from 'vitest'
import { weeklyDraft, weeklyInput, type WeeklyItem } from './weeklyNutrition'

describe('weekly nutrition draft', () => {
  it('keeps weekday and quantity, and never mutates the template when tailoring', () => {
    const source: WeeklyItem[] = [{ weekday: 3, meal: 'lunch', food_id: 'food', grams: '150.0',
      food: null, name: '', portion_name: '', kcal: null, protein_g: null, carbs_g: null, fat_g: null, fiber_g: null }]
    const draft = weeklyDraft(source, 'Unavailable')
    expect(draft[0].name).toBe('Unavailable')
    draft[0].grams = '175,5'
    expect(source[0].grams).toBe('150.0')
    expect(weeklyInput(draft)).toEqual([{ weekday: 3, meal: 'lunch', food_id: 'food', grams: '175.5', portion_name: '' }])
  })
})
