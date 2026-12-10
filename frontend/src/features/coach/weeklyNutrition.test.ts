import { describe, expect, it } from 'vitest'
import { templateAttempt, weeklyDraft, weeklyInput, type WeeklyItem } from './weeklyNutrition'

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

describe('template creation retry identity', () => {
  it('reuses an ID for identical input and rotates it for changed name or quantity', () => {
    let sequence = 0
    const next = () => String(++sequence)
    const body = { name: 'Week A', items: [{ weekday: 0, meal: 'lunch' as const, food_id: 'food', grams: '100', portion_name: '' }] }
    const original = templateAttempt(null, body, next)
    expect(templateAttempt(original, { ...body, items: body.items.map(x => ({ ...x })) }, next)).toBe(original)
    const renamed = templateAttempt(original, { ...body, name: 'Week B' }, next)
    expect(renamed.id).not.toBe(original.id)
    const resized = templateAttempt(renamed, { ...body, name: 'Week B', items: [{ ...body.items[0], grams: '150' }] }, next)
    expect(resized.id).not.toBe(renamed.id)
    expect(sequence).toBe(3)
  })
})
